/**
 * Four counts of where the web and desktop apps still work around the kit (apps/web/AGENTS.md):
 *
 *   bun scripts/ui-counters.ts                the four totals in the working tree; exits 0
 *   bun scripts/ui-counters.ts --base <rev>   the same in <rev> too, with the lines that are new; exits 1 when a
 *                                            total is higher here than there
 *
 * A pull request is compared with the commit it sits on, never with committed numbers: two pull requests that each
 * pass alone cannot turn main red by merging one after the other. Only totals decide, so moving code between files
 * passes. A deliberate rise (reverting a cleanup) passes when a commit in `<rev>..HEAD` has a line of its own
 * `ui-counters-accept: <counter id>`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { jsxTags } from "../apps/web/test/jsx-scan";
import { lineAt, withoutComments } from "./ui-check";

export type Hit = { file: string; line: number; text: string };
/** Text of each file the counters read, by repository path. */
export type Tree = Map<string, string>;

const APP_CSS = ["apps/web/src/**/*.css", "apps/desktop/src/**/*.css"];
// tokens.css is left out below: it is the sheet that defines the type scale.
const SHEETS = [...APP_CSS, "packages/ui/src/styles/*.css"];
const APP_TSX = ["apps/web/src/**/*.tsx", "apps/desktop/src/**/*.tsx"];
const DIRS = ["apps/web/src", "apps/desktop/src", "packages/ui/src/styles"];

const globs = new Map([...SHEETS, ...APP_TSX].map((g) => [g, new Bun.Glob(g)]));
const matches = (patterns: string[], path: string) => patterns.some((g) => globs.get(g)?.match(path));
const wanted = (path: string) =>
  !path.includes("node_modules") &&
  path !== "packages/ui/src/styles/tokens.css" &&
  matches([...SHEETS, ...APP_TSX], path);

/** The documented widths (responsive.css): 640, 760 and 1199, and the first px past each. em and rem are always off. */
const BREAKPOINTS = new Set(["640px", "641px", "760px", "761px", "1199px", "1200px"]);
/* The lookahead leaves `width` unconsumed, so both bounds of `641px <= width < 900px` are read. */
const WIDTH = /width\s*(?::|[<>]=?)\s*(\d+(?:\.\d+)?(?:px|r?em))|(\d+(?:\.\d+)?(?:px|r?em))\s*[<>]=?\s*(?=width)/g;

type Counter = {
  id: string;
  files: string[];
  /** Where each hit starts in a file's text. */
  find: (source: string) => number[];
  many: string;
  fix: string;
};

const KIT_CLASS = /\.ac-[\w-]/;

/**
 * Whether a selector styles a kit element: its last compound names an .ac-* class, or is a bare element or attribute
 * under one (`.ac-btn svg`, the kit's insides). An app element merely placed in a kit part (`.ac-msg .artifact-cards`)
 * or a kit class inside :not() or :has() (`.row:not(.ac-chip)`) is the app styling its own element.
 */
export function restylesKit(selector: string) {
  const own = selector.replace(/:(?:not|has)\((?:[^()]|\([^()]*\))*\)/g, "");
  if (!KIT_CLASS.test(own)) return false;
  const last =
    own
      .trim()
      .split(/\s*[\s>+~]\s*/)
      .at(-1) ?? "";
  return KIT_CLASS.test(last) || !last.includes(".");
}

/** The selectors of a list, split at its top-level commas only: `.a :is(b, .c), .d` is two selectors. */
export function selectorsOf(list: string) {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === "(") depth++;
    else if (list[i] === ")") depth--;
    else if (list[i] === "," && depth === 0) {
      out.push(list.slice(start, i));
      start = i + 1;
    }
  }
  return [...out, list.slice(start)];
}

export const COUNTERS: Counter[] = [
  {
    id: "kit-boundary",
    files: APP_CSS,
    // Each selector of a style rule (at-rule preludes left out) that styles a kit element.
    find: (source) => {
      const out: number[] = [];
      for (const m of withoutComments(source, false).matchAll(/([^{};]+)\{/g)) {
        const group = m[1] ?? "";
        if (group.trim().startsWith("@")) continue;
        let at = m.index;
        for (const part of selectorsOf(group)) {
          if (restylesKit(part)) out.push(at + part.length - part.trimStart().length);
          at += part.length + 1;
        }
      }
      return out;
    },
    many: "app styles that restyle a shared component (.ac-*)",
    fix: "Change the component in packages/ui instead, or give it a variant or a prop.",
  },
  {
    id: "raw-elements",
    files: APP_TSX,
    find: (tsx) => [
      ...[...tsx.matchAll(/<(button|input|textarea)(?=[\s/>])/g)].map((m) => m.index),
      ...["div", "span", "li", "tr"]
        .flatMap((tag) => jsxTags(tsx, tag))
        .filter((t) => /\bonClick=/.test(t.props))
        .map((t) => t.index),
    ],
    many: "raw controls (<button>, <input>, <textarea>, or a clickable div, span, li or tr)",
    fix: "Use the kit's Button, Input, Textarea, Checkbox, Select or a row instead.",
  },
  {
    id: "type-raw",
    files: SHEETS,
    find: (source) =>
      [...withoutComments(source, false).matchAll(/(?:^|[;{\s])font(?:-size)?\s*:[^;{}]*\d(?:px|rem)\b/g)].map(
        (m) => m.index + m[0].indexOf("font"),
      ),
    many: "font sizes in raw px or rem",
    fix: "Use a --text-* token from tokens.css instead.",
  },
  {
    id: "breakpoints",
    files: SHEETS,
    find: (source) =>
      [...withoutComments(source, false).matchAll(/@media([^{]*)\{/g)]
        .filter((m) => [...(m[1] ?? "").matchAll(WIDTH)].some((w) => !BREAKPOINTS.has(w[1] ?? w[2] ?? "")))
        .map((m) => m.index),
    many: "width queries off the documented breakpoints",
    fix: "Use 640, 760 or 1199 (641, 761 or 1200 as a lower bound) from responsive.css instead.",
  },
];

/** Every hit of every counter in a tree, by counter id. */
export function count(tree: Tree): Record<string, Hit[]> {
  const out: Record<string, Hit[]> = {};
  for (const counter of COUNTERS) {
    const hits: Hit[] = [];
    for (const [file, source] of tree) {
      if (!wanted(file) || !matches(counter.files, file)) continue;
      const lines = source.split("\n");
      for (const at of counter.find(source)) {
        const line = lineAt(source, at);
        hits.push({ file, line, text: (lines[line - 1] ?? "").trim().slice(0, 160) });
      }
    }
    out[counter.id] = hits;
  }
  return out;
}

/**
 * The head's hits that are new: not in the same file at the base, and not a line that left another file (a move).
 * Matched by text, so a hit that only changed line number is not new.
 */
export function added(base: Hit[], head: Hit[]): Hit[] {
  const take = (from: Hit[], minus: Hit[], key: (h: Hit) => string) => {
    const left = new Map<string, number>();
    for (const h of minus) left.set(key(h), (left.get(key(h)) ?? 0) + 1);
    return from.filter((h) => {
      const n = left.get(key(h)) ?? 0;
      left.set(key(h), n - 1);
      return n <= 0;
    });
  };
  const inFile = (h: Hit) => `${h.file}\n${h.text}`;
  const gone = take(base, head, inFile);
  return take(take(head, base, inFile), gone, (h) => h.text);
}

function git(root: string, args: string[], stdin?: string) {
  const run = Bun.spawnSync(["git", ...args], {
    cwd: root,
    stdin: stdin === undefined ? "ignore" : Buffer.from(stdin),
  });
  if (!run.success) throw new Error(`git ${args.join(" ")}: ${run.stderr.toString().trim()}`);
  return run.stdout;
}

export function workingTree(root: string): Tree {
  const tree: Tree = new Map();
  for (const glob of globs.values())
    for (const path of glob.scanSync({ cwd: root }))
      if (wanted(path)) tree.set(path, readFileSync(join(root, path), "utf8"));
  return tree;
}

/** The same files as committed in `rev`, read in one `git cat-file --batch`. */
export function revisionTree(root: string, rev: string): Tree {
  const names = git(root, ["ls-tree", "-r", "-z", "--name-only", rev, "--", ...DIRS])
    .toString()
    .split("\0")
    .filter(wanted);
  const out = git(root, ["cat-file", "--batch"], names.map((n) => `${rev}:${n}\n`).join(""));
  const tree: Tree = new Map();
  let at = 0;
  for (const name of names) {
    const eol = out.indexOf(10, at);
    const size = Number(out.toString("utf8", at, eol).split(" ")[2]);
    tree.set(name, out.toString("utf8", eol + 1, eol + 1 + size));
    at = eol + 1 + size + 1;
  }
  return tree;
}

/** Counter ids that `ui-counters-accept:` lines in commit messages accept. */
export const acceptedIn = (messages: string) =>
  new Set([...messages.matchAll(/^ui-counters-accept:\s*(.+?)\s*$/gm)].map((m) => m[1] as string));

/** The report's lines, and the new lines of each counter whose total rose with no accept line. */
export function report(head: Tree, base?: { name: string; tree: Tree; accepted?: Set<string> }) {
  const now = count(head);
  const failing: { counter: Counter; hits: Hit[] }[] = [];
  if (!base) return { lines: COUNTERS.map((c) => `${c.id}: ${now[c.id]?.length}  ${c.many}`), failing };
  const was = count(base.tree);
  const lines = [`UI counters against ${base.name}`];
  const details: string[] = [];
  for (const c of COUNTERS) {
    const before = was[c.id] ?? [];
    const after = now[c.id] ?? [];
    const delta = after.length - before.length;
    const change = delta > 0 ? `${delta} more` : delta < 0 ? `${-delta} fewer` : "same";
    lines.push(`${c.id}: ${before.length} → ${after.length} (${change})  ${c.many}`);
    const hits = added(before, after);
    if (!hits.length) continue;
    if (delta <= 0) details.push("", `${c.id}: new lines, with the total not higher (for information). ${c.fix}`);
    else if (base.accepted?.has(c.id))
      details.push(
        "",
        `${c.id}: the total rose by ${delta}, accepted by a commit line \`ui-counters-accept: ${c.id}\`.`,
      );
    else {
      failing.push({ counter: c, hits });
      details.push(
        "",
        `${c.id}: the total of ${c.many} rose by ${delta}. ${c.fix} These lines are new; taking out any ${delta} of them, or ${delta} older ones, passes:`,
      );
    }
    for (const h of hits) details.push(`  ${h.file}:${h.line}  ${h.text}`);
  }
  if (failing.length)
    details.push(
      "",
      "A deliberate rise, such as a revert, passes with a commit line of its own `ui-counters-accept: <counter id>`.",
    );
  return { lines: [...lines, ...details], failing };
}

const escapeData = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");

if (import.meta.main) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--base");
  const rev = i >= 0 ? args[i + 1] : undefined;
  if (i >= 0 && !rev) throw new Error("--base needs a revision");
  const root = git(process.cwd(), ["rev-parse", "--show-toplevel"]).toString().trim();
  const base = rev
    ? {
        name: git(root, ["rev-parse", "--short", rev]).toString().trim(),
        tree: revisionTree(root, rev),
        accepted: acceptedIn(git(root, ["log", "--format=%B", `${rev}..HEAD`]).toString()),
      }
    : undefined;
  const { lines, failing } = report(workingTree(root), base);
  console.log(lines.join("\n"));
  // On stderr, so the step's copy of stdout in the job summary stays plain text.
  if (process.env.GITHUB_ACTIONS === "true")
    for (const { counter, hits } of failing)
      for (const h of hits)
        console.error(
          `::error file=${h.file},line=${h.line},title=UI counter ${counter.id}::${escapeData(`A new line, and the total of ${counter.many} rose. ${counter.fix}`)}`,
        );
  process.exit(failing.length ? 1 : 0);
}
