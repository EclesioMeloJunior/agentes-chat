import { expect, test } from "bun:test";
import { cssText, files, read } from "./ratchet";

/*
 * No dead CSS and no parallel copies of one block (G11): a class in layout.css that no source names, and a class given a
 * top-level block of its own more than once in one sheet (each copy a place a fix can miss).
 */
const SHEET = "apps/web/src/layout.css";
const SOURCES = [...files("apps/web/src/**/*.{ts,tsx}"), ...files("packages/client/src/**/*.ts")].map(read).join("\n");

/** The selectors of a sheet's top-level rules (outside any at-rule), as written. */
const topLevelSelectors = (css: string) => {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === "{") {
      if (depth === 0) out.push(css.slice(start, i).trim());
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) start = i + 1;
    } else if (c === ";" && depth === 0) start = i + 1;
  }
  return out.filter((s) => !s.startsWith("@"));
};

/** A modifier a source builds from its stem (`code-tok--${kind}`) counts as named. */
const built = (c: string) => {
  const stem = c.match(/^(.*(?:--|__))[\w-]+$/)?.[1];
  return !!stem && SOURCES.includes(`${stem}\${`);
};

test("every class layout.css styles is named by some source", () => {
  const css = cssText(SHEET);
  const classes = new Set([...css.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1] as string));
  expect([...classes].filter((c) => !c.startsWith("ac-") && !SOURCES.includes(c) && !built(c))).toEqual([]);
});

test("one top-level block per class in a sheet", () => {
  const seen = new Map<string, number>();
  for (const s of topLevelSelectors(cssText(SHEET))) if (/^\.[\w-]+$/.test(s)) seen.set(s, (seen.get(s) ?? 0) + 1);
  expect([...seen].filter(([, n]) => n > 1).map(([s]) => s)).toEqual([]);
});
