/**
 * The geometry baseline only shrinks (G12): `baseline.json` may not gain an entry against the merge base, or the
 * baseline turns into where offenders go instead of being fixed.
 *
 *   bun scripts/geometry/baseline-shrinks.ts <base ref> [<head ref>]
 *
 * Two ways an entry may be new:
 * - its rule is new (not in the merge base's rules.js): what a new rule finds on the day it lands is its starting debt;
 * - a commit in the range says so on a line of its own, `geometry-accept: <entry, or a rule's name>`, for a false
 *   positive the owner agreed to accept.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 << 20 });

/** A rule's name from an entry: `edge@320 a.ac-btn in li.row` → `edge`. */
export const ruleOf = (entry: string) => entry.slice(0, entry.indexOf("@"));

/** The rule names a rules.js defines (`name(out) {`) and check.ts's own (`cascadeorder`). */
export const rulesIn = (source: string) => new Set([...source.matchAll(/^ {4}(\w+)\(out\) \{/gm)].map((m) => m[1]));

/** What `geometry-accept:` lines in the range's messages accept. */
export const acceptedIn = (messages: string) =>
  new Set([...messages.matchAll(/^geometry-accept:\s*(.+?)\s*$/gm)].map((m) => m[1] as string));

/** The entries added that no new rule and no accept line covers. */
export function unexplained(base: string[], now: string[], baseRules: Set<string>, accepted: Set<string>) {
  const had = new Set(base);
  return now.filter((e) => !had.has(e) && baseRules.has(ruleOf(e)) && !accepted.has(e) && !accepted.has(ruleOf(e)));
}

if (import.meta.main) {
  const [baseRef, headRef = "HEAD"] = process.argv.slice(2);
  if (!baseRef) throw new Error("Usage: baseline-shrinks.ts <base ref> [<head ref>]");
  const base = git("merge-base", baseRef, headRef).trim();
  const show = (path: string) => git("show", `${base}:${path}`);
  const before: string[] = JSON.parse(show("scripts/geometry/baseline.json"));
  const now: string[] = JSON.parse(readFileSync(join(import.meta.dir, "baseline.json"), "utf8"));
  const baseRules = rulesIn(show("scripts/geometry/rules.js"));
  baseRules.add("cascadeorder");
  const accepted = acceptedIn(git("log", "--format=%B", `${base}..${headRef}`));
  const added = unexplained(before, now, baseRules, accepted);
  console.log(`baseline: ${before.length} → ${now.length} entries, ${added.length} added without a reason`);
  for (const e of added) console.error(`ADDED ${e}`);
  if (added.length)
    console.error(
      "Fix the offender instead. A false positive the owner agreed to accept needs a commit line `geometry-accept: <entry>`.",
    );
  process.exitCode = added.length ? 1 : 0;
}
