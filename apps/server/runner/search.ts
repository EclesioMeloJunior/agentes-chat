import { type EventEmitter, once } from "node:events";
import type { Dirent } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { type FileMatch, MAX_INLINE_FILE_BYTES } from "@agenteschat/adapters/machine-protocol";
import { RunnerError } from "./errors";
import { closedToRead, hiddenPart, isInside, openReal } from "./paths";

/** How long one search may take; past it, what was found so far comes back `truncated`. */
export const SEARCH_BUDGET_MS = 10_000;
/** Characters of a line the pattern is tried on, and characters of it sent back: a minified line is noise. */
const MATCH_CHARS = 2000;
const SHOWN_CHARS = 400;
/** As git: a NUL byte in the first 8000 bytes makes a file binary. */
const BINARY_PROBE = 8000;
/** Folders a walk never enters: installed packages, not the code being searched. Named as the start, they are. */
const SKIPPED_DIRS = new Set(["node_modules"]);

/**
 * Matches lines in a worker thread, so a pattern that backtracks without end is ended with the thread (`terminate`)
 * when the budget runs out, instead of freezing the runner. It answers the indexes of the matching lines.
 */
const MATCHER = `const { parentPort, workerData } = require("node:worker_threads");
const re = new RegExp(workerData.source, workerData.flags);
parentPort.on("message", ({ lines, max }) => {
  const found = [];
  for (let i = 0; i < lines.length && found.length < max; i++) if (re.test(lines[i])) found.push(i);
  parentPort.postMessage(found);
});`;

export interface SearchOptions {
  /** The real folder nothing may leave: the agent's folder, an allowed folder, or its home. */
  root: string;
  /** Where the search starts (a real path inside `root`, a file or a folder) and how its paths are shown. */
  start: { abs: string; rel: string };
  pattern: string;
  regex?: boolean;
  /** On file names: `*` and `?` as a shell takes them (`*.ts`, `test_?.py`). */
  glob?: string;
  caseInsensitive?: boolean;
  maxResults: number;
  contextLines: number;
  /** Real paths to leave out too: files that hold the agent's saved secrets, a browser profile. */
  skip?: (abs: string) => boolean;
  /** The agent's saved values out of what is sent back. */
  redact?: (text: string) => string;
  budgetMs?: number;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A whole name against shell `*` and `?`, two pointers and no RegExp: a run of stars, translated to `.*.*…`, backtracks
 * exponentially, and the glob is tried on the runner's own thread, not in the matcher's worker.
 */
export function globMatch(glob: string, name: string): boolean {
  let g = 0;
  let n = 0;
  let star = -1;
  let from = 0;
  while (n < name.length) {
    if (g < glob.length && (glob[g] === "?" || glob[g] === name[n])) {
      g++;
      n++;
    } else if (g < glob.length && glob[g] === "*") {
      star = g++;
      from = n;
    } else if (star >= 0) {
      g = star + 1;
      n = ++from;
    } else {
      return false;
    }
  }
  while (glob[g] === "*") g++;
  return g === glob.length;
}

/**
 * `search` (`SEARCH_PROTOCOL`): every file it reaches passes `read`'s checks. It stays inside `root` by real path,
 * follows a link only to a file inside it and never into a folder, and leaves out hidden files and folders, what the
 * file tools keep closed (`closedToRead`: names like a key, a token or an env file, a repository's `.git`, account
 * folders), files over `read`'s limit and binary files.
 */
export async function searchFiles(o: SearchOptions): Promise<{ hits: FileMatch[]; truncated: boolean }> {
  const source = o.regex ? o.pattern : escapeRe(o.pattern);
  const flags = o.caseInsensitive ? "i" : "";
  try {
    new RegExp(source, flags);
  } catch (error) {
    throw new RunnerError("bad_request", `The pattern isn't a valid regular expression: ${(error as Error).message}`);
  }
  const glob = o.glob?.trim();
  const named = (name: string) => !glob || globMatch(glob, name);
  const deadline = Date.now() + (o.budgetMs ?? SEARCH_BUDGET_MS);
  const hits: FileMatch[] = [];
  let matches = 0;
  let truncated = false;
  const worker = new Worker(MATCHER, { eval: true, workerData: { source, flags } });
  /** The matching lines' indexes, or null when the budget ran out first. */
  const match = async (lines: string[], max: number): Promise<number[] | null> => {
    const out = new AbortController();
    const timer = setTimeout(() => out.abort(), Math.max(0, deadline - Date.now()));
    worker.postMessage({ lines: lines.map((l) => l.slice(0, MATCH_CHARS)), max });
    try {
      // Node's Worker is an EventEmitter; the typings this build resolves don't say so.
      const [found] = await once(worker as unknown as EventEmitter, "message", { signal: out.signal });
      return found as number[];
    } catch (error) {
      if (out.signal.aborted) return null;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };

  /** A plain file inside `root` by real path, opened as it is now (a link, or a part of its path swapped since the walk saw it, is checked here, right before reading); null when it is left out. */
  const readInside = async (abs: string): Promise<Buffer | null> => {
    const real = await realpath(abs).catch(() => null);
    if (!real || !isInside(o.root, real) || o.skip?.(real)) return null;
    const rel = path.relative(o.root, real);
    if (hiddenPart(rel) || closedToRead(rel)) return null;
    const file = await openReal(real).catch(() => null);
    if (!file) return null;
    try {
      const st = await file.stat();
      if (!st.isFile() || st.size > MAX_INLINE_FILE_BYTES) return null;
      const data = await file.readFile();
      return data.byteLength > MAX_INLINE_FILE_BYTES || data.subarray(0, BINARY_PROBE).includes(0) ? null : data;
    } catch {
      return null;
    } finally {
      await file.close();
    }
  };

  /** False when the search is over (the cap or the budget). */
  const searchFile = async (abs: string, shown: string): Promise<boolean> => {
    const data = await readInside(abs);
    if (!data) return true;
    // Redacted whole before it is split or matched: a value over several lines (a PEM key) is hidden too, and a
    // pattern never runs on a saved value, so hits can't spell one out piece by piece. Lines are counted as read_file
    // shows the file.
    const raw = data.toString("utf8");
    const lines = (o.redact ? o.redact(raw) : raw).split(/\r?\n/);
    const left = o.maxResults - matches;
    const found = await match(lines, left + 1);
    if (found === null) {
      truncated = true;
      return false;
    }
    if (found.length > left) truncated = true;
    const matched = new Set(found.slice(0, left));
    let shownTo = -1;
    for (const i of matched) {
      const last = Math.min(lines.length - 1, i + o.contextLines);
      for (let j = Math.max(shownTo + 1, i - o.contextLines); j <= last; j++) {
        const line = lines[j] ?? "";
        hits.push({
          path: shown,
          line: j + 1,
          text: line.length > SHOWN_CHARS ? `${line.slice(0, SHOWN_CHARS)}…` : line,
          ...(matched.has(j) ? {} : { context: true as const }),
        });
      }
      shownTo = Math.max(shownTo, last);
    }
    matches += matched.size;
    return !truncated;
  };

  const walk = async (dir: string, rel: string): Promise<boolean> => {
    let items: Dirent[];
    try {
      // The walk joins real names onto a real start, so a folder whose real path differs was swapped for a link.
      if ((await realpath(dir)) !== dir) return true;
      items = await readdir(dir, { withFileTypes: true });
    } catch {
      return true; // a folder it can't read: left out
    }
    items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const item of items) {
      if (Date.now() >= deadline) {
        truncated = true;
        return false;
      }
      if (item.name.startsWith(".")) continue;
      const abs = path.join(dir, item.name);
      const shown = rel ? `${rel.replace(/\/+$/, "")}/${item.name}` : item.name;
      if (closedToRead(path.relative(o.root, abs))) continue;
      if (item.isDirectory()) {
        if (SKIPPED_DIRS.has(item.name)) continue;
        if (!(await walk(abs, shown))) return false;
        continue;
      }
      // A link is read only when it reaches a plain file inside the folder (`readInside`), never a folder.
      if (!item.isFile() && !item.isSymbolicLink()) continue;
      if (!named(item.name)) continue;
      if (!(await searchFile(abs, shown))) return false;
    }
    return true;
  };

  try {
    const st = await stat(o.start.abs);
    if (st.isDirectory()) await walk(o.start.abs, o.start.rel);
    else if (named(path.basename(o.start.abs))) await searchFile(o.start.abs, o.start.rel);
  } finally {
    await worker.terminate();
  }
  return { hits, truncated };
}
