import { appendFile, lstat, readdir, readFile, rename, rmdir, unlink } from "node:fs/promises";
import path from "node:path";
import { errnoCode } from "./errors";

/**
 * One person's seats of the right hand become one folder (ADR 0175, addendum of 2026-12-04): what the server names
 * in `AgentScope.mergeFolders` moves into the folder the request works in. Nothing is overwritten: a file whose name
 * is taken stays beside it as `<name>.from-<id8><ext>`, a day file of the notes (`memory/log/…`, `memory/<date>…`) is
 * appended to the one already there, and a file with the same bytes is dropped. Run again it finds nothing to move.
 */

const DAY_FILE = /^memory\/(log\/.+|\d{4}-\d{2}-\d{2}[^/]*)$/;
/** What the runner keeps for a folder (its browser profile, …): two of one name are never mixed file by file. */
const RUNNER_OWN = ".agentes";
/** A folder's notes, all that `notes` moves. */
const NOTES = ["MEMORY.md", "memory"];

interface Moved {
  moved: number;
  appended: string[];
  renamed: string[];
}

async function lstatOrNull(p: string) {
  try {
    return await lstat(p);
  } catch (err) {
    if (errnoCode(err) === "ENOENT") return null;
    throw err;
  }
}

/** `name.from-<id8>.ext`, or with `-2`, `-3`… when that is taken too. */
async function freeName(dir: string, name: string, id8: string) {
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  for (let n = 1; ; n++) {
    const candidate = `${base}.from-${id8}${n > 1 ? `-${n}` : ""}${ext}`;
    if (!(await lstatOrNull(path.join(dir, candidate)))) return candidate;
  }
}

async function sameBytes(a: string, b: string) {
  const [x, y] = await Promise.all([lstat(a), lstat(b)]);
  return x.size === y.size && (await readFile(a)).equals(await readFile(b));
}

/** Moves everything in `src` into `dst`, folder by folder; links are moved as links, never followed. */
async function moveInto(src: string, dst: string, id8: string, rel: string, out: Moved, only?: string[]) {
  for (const entry of await readdir(src, { withFileTypes: true })) {
    if (only && !only.includes(entry.name)) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    const at = rel ? `${rel}/${entry.name}` : entry.name;
    const there = await lstatOrNull(to);
    if (!there) {
      await rename(from, to);
      out.moved++;
    } else if (entry.isDirectory() && there.isDirectory() && rel.split("/")[0] !== RUNNER_OWN) {
      await moveInto(from, to, id8, at, out);
      await rmdir(from).catch(() => undefined);
    } else if (entry.isFile() && there.isFile() && (await sameBytes(from, to))) {
      await unlink(from);
    } else if (entry.isFile() && there.isFile() && DAY_FILE.test(at)) {
      // ponytail: a crash between the append and the unlink appends that day file twice on the next merge.
      await appendFile(to, `\n${await readFile(from, "utf8")}`);
      await unlink(from);
      out.appended.push(at);
    } else {
      const name = await freeName(dst, entry.name, id8);
      await rename(from, path.join(dst, name));
      out.renamed.push(`${at} → ${rel ? `${rel}/` : ""}${name}`);
    }
  }
}

/** One merge at a time per target folder: two requests at once would race over the same files. */
const merging = new Map<string, Promise<void>>();

/**
 * Moves the folders of `workspaceReal` named `<anything>-<id8>` for each of `ids8` into `target` (a real path in it),
 * then removes them; with `notes`, only their notes (`MEMORY.md`, `memory/`), and they stay. Only plain folders directly
 * in the workspace, never `target` itself. Never throws: a folder that can't be merged now stays for the next request,
 * and the line says why.
 */
export function mergeFolders(
  workspaceReal: string,
  target: string,
  ids8: string[],
  log: (line: string) => void = (line) => console.log(line),
  notes = false,
): Promise<void> {
  const before = merging.get(target) ?? Promise.resolve();
  const next = before.then(async () => {
    const entries = await readdir(workspaceReal, { withFileTypes: true }).catch(() => []);
    for (const id8 of ids8) {
      for (const entry of entries) {
        const src = path.join(workspaceReal, entry.name);
        if (!entry.isDirectory() || !entry.name.endsWith(`-${id8}`) || src === target) continue;
        const out: Moved = { moved: 0, appended: [], renamed: [] };
        try {
          if (notes) {
            const kept = (await readdir(src)).filter((name) => NOTES.includes(name));
            if (!kept.length) continue;
            await moveInto(src, target, id8, "", out, kept);
          } else {
            await moveInto(src, target, id8, "", out);
            await rmdir(src);
          }
          const kept = out.renamed.length ? `; kept both: ${out.renamed.join(", ")}` : "";
          const added = out.appended.length ? `; appended: ${out.appended.join(", ")}` : "";
          const what = notes ? "notes of folder" : "folder";
          log(`merged ${what} ${entry.name} into ${path.basename(target)}: ${out.moved} moved${added}${kept}`);
        } catch (err) {
          log(`merging folder ${entry.name} into ${path.basename(target)} stopped: ${String(err)}`);
        }
      }
    }
  });
  const settled = next.finally(() => {
    if (merging.get(target) === settled) merging.delete(target);
  });
  merging.set(target, settled);
  return settled;
}
