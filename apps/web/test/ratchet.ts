import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

/** The repository's root, for paths that read the same on every machine. */
export const ROOT = join(import.meta.dir, "../../..");

/** Every file under the root matching `pattern` (a glob), as root-relative paths, sorted. */
export function files(pattern: string, skip: (path: string) => boolean = () => false) {
  return [...new Bun.Glob(pattern).scanSync({ cwd: ROOT })]
    .filter((p) => !p.includes("node_modules") && !skip(p))
    .sort();
}

export const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** CSS without its comments, so a rule written in prose never counts. */
export const cssText = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * A ratchet: a committed count per key (a file) that may only go down. Returns the keys that grew past their count,
 * with both numbers; a key not in the file counts as 0. `UPDATE_RATCHETS=1` writes today's counts (after a fix, to
 * lock it in). The JSON lives in `apps/web/test/ratchets/<name>.json`.
 */
export function ratchet(name: string, counts: Record<string, number>) {
  const file = join(import.meta.dir, "ratchets", `${name}.json`);
  const now = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
  if (process.env.UPDATE_RATCHETS) {
    const sorted = Object.fromEntries(Object.entries(now).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(file, `${JSON.stringify(sorted, null, 2)}\n`);
  }
  const was: Record<string, number> = JSON.parse(readFileSync(file, "utf8"));
  return Object.entries(now)
    .filter(([key, n]) => n > (was[key] ?? 0))
    .map(([key, n]) => `${key}: ${n} (was ${was[key] ?? 0})`);
}

export const rel = (path: string) => relative(ROOT, path);
