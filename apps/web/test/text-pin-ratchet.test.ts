import { expect, test } from "bun:test";
import { countBy } from "./jsx-scan";
import { files, ratchet, read } from "./ratchet";

/**
 * Two kinds of test that pass while the screen is broken and fail on any rename or restyle: a phone test that reads
 * the app's source as text, and a test that pins a stylesheet's values. The ones there today stay until their screen
 * is next touched; a new one fails here. Test a phone screen's decision as a value from its feature's `logic.ts`; leave
 * layout to the Geometry check (an offender and a sound twin in its fixture), and a hover or focus rule to a component
 * test with the real interaction. A sweep over every stylesheet for a known bug class is still welcome: lock it in
 * with `UPDATE_RATCHETS=1`.
 */

const TEST_FILE = /\.test\.tsx?$/;

test("no new phone test reads the app's source as text", () => {
  const reads = countBy(
    files("apps/mobile/test/**/*.{ts,tsx}").filter((p) => TEST_FILE.test(p)),
    read,
    (s) =>
      (s.match(/\b(?:readFileSync|Bun\.file)\(/g)?.length ?? 0) +
      (s.match(/from "[^"]*\/(?:chat-screen-source|main-stack)"/g)?.length ?? 0),
  );
  expect(ratchet("phone-source-reads", reads)).toEqual([]);
});

/** A quoted CSS value: a length or time, a token, a calc(), or a whole `property: value`. */
const CSS_VALUE =
  /(["'`])(?:[^"'`\n]*?(?:\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|ms|deg)\b|var\(--|calc\()[^"'`\n]*?|[a-z-]+: [^"'`\n]+)\1/;

test("no new test pins a stylesheet's values", () => {
  const pins = countBy(
    ["apps/web", "apps/desktop", "packages/ui"]
      .flatMap((dir) => files(`${dir}/test/**/*.{ts,tsx}`))
      .filter((p) => TEST_FILE.test(p) && !p.endsWith("text-pin-ratchet.test.ts")),
    read,
    (s) =>
      /\.css\b|\bbuiltCss\(|\bcssText\(/.test(s)
        ? s
            .split("\n")
            .filter(
              (line) => /\.(?:toBe|toEqual|toContain|toContainEqual|toMatch)\(/.test(line) && CSS_VALUE.test(line),
            ).length
        : 0,
  );
  expect(ratchet("css-value-pins", pins)).toEqual([]);
});
