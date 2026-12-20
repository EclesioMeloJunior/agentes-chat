import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** A phone's picture of a story: 390 wide, less the frame's 16 on each side. */
const PHONE = 358;

test("a story's frame is never wider than a phone's picture", () => {
  // A wider fixed width says `maxWidth: "100%"` (or is a `min()` with the window): a phone's picture cuts the part,
  // which reads as the part's own fault (a call bar without Leave, a fact strip without its third fact).
  const dir = join(import.meta.dir, "../stories");
  const wide = readdirSync(dir)
    .filter((f) => f.endsWith(".stories.tsx"))
    .flatMap((f) =>
      [...readFileSync(join(dir, f), "utf8").matchAll(/style=\{\{([^{}]*)\}\}/g)]
        .filter((m) => {
          const style = m[1] ?? "";
          return Number(/(?:^|[\s,])width: (\d+)/.exec(style)?.[1] ?? 0) > PHONE && !style.includes("maxWidth");
        })
        .map((m) => `${f}: ${m[0]}`),
    );
  expect(wide).toEqual([]);
});
