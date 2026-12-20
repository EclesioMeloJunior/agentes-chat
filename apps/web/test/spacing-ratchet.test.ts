import { expect, test } from "bun:test";
import { countBy } from "./jsx-scan";
import { cssText, files, ratchet } from "./ratchet";

/*
 * Spacing on the scale (G8) and dividers by space (G9), held at today's count file by file (`ratchets/`): a file's
 * count may only go down. The scale is 4, 8, 12, 16, 24 and 32, through the tokens (`--space-*`, `--form-gap`,
 * `--row-py`, `--dialog-pad`); tokens.css itself is the one place a raw value belongs.
 */
const SHEETS = [
  ...files("apps/web/src/**/*.css"),
  ...files("apps/desktop/src/**/*.css"),
  ...files("packages/ui/src/styles/*.css", (p) => p.endsWith("/tokens.css")),
];
const SCALE = new Set([0, 4, 8, 12, 16, 24, 32]);

/** The values of a sheet's padding, margin and gap declarations. */
const spacing = (css: string) =>
  [
    ...css.matchAll(
      /(?:^|[;{\s])(?:padding|margin)(?:-[a-z-]+)?\s*:\s*([^;{}]+)|(?:^|[;{\s])(?:row-|column-)?gap\s*:\s*([^;{}]+)/g,
    ),
  ].map((m) => m[1] ?? m[2] ?? "");
const pxOf = (value: string) => [...value.matchAll(/(-?\d*\.?\d+)px\b/g)].map((m) => Math.abs(Number(m[1])));
// The in-between steps (2, 6 and 10 px) name values off the scale: a sheet that writes them is still off it.
const OFF_SCALE_TOKEN = /var\(--space-(?:half|1h|2h)\)/;

test("padding, margin and gap in raw px only go away", () => {
  const raw = countBy(SHEETS, cssText, (css) => spacing(css).filter((v) => pxOf(v).some((n) => n !== 0)).length);
  expect(ratchet("spacing-raw", raw)).toEqual([]);
});

test("a value off the 4/8/12/16/24/32 scale never comes back: a new one fails at once", () => {
  const off = countBy(
    SHEETS,
    cssText,
    (css) => spacing(css).filter((v) => OFF_SCALE_TOKEN.test(v) || pxOf(v).some((n) => !SCALE.has(n))).length,
  );
  expect(ratchet("spacing-offscale", off)).toEqual([]);
});

test("a hand-drawn hairline between groups only goes away: sections are grouped by space (`Section`)", () => {
  const lines = countBy(
    SHEETS,
    cssText,
    (css) => css.match(/border-(top|bottom)\s*:\s*1px solid var\(--line/g)?.length ?? 0,
  );
  expect(ratchet("hairlines", lines)).toEqual([]);
});
