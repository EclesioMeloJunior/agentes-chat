import { describe, expect, test } from "bun:test";
import { type CallArt, paintCallArt } from "../src/sky/call-art";
import { pixelOf, spriteTone } from "../src/sky/math";

const ARTS: CallArt[] = ["sky", "night", "dusk", "meadow", "agents", "agents-night"];

describe("call backgrounds", () => {
  test("each picture fills every pixel, the same way every time, and no two are alike", () => {
    const seen = new Set<string>();
    for (const art of ARTS) {
      const a = paintCallArt(art, 320, 180);
      expect(a.every((p) => p !== 0)).toBe(true);
      expect(paintCallArt(art, 320, 180)).toEqual(a);
      seen.add(Buffer.from(a.buffer).toString("base64"));
    }
    expect(seen.size).toBe(ARTS.length);
  });

  test("the pixel agents keep out of the middle, where the person stands", () => {
    const bodies = new Set(
      ["sky", "indigo", "violet", "rose", "amber", "green", "teal"].map((c) => pixelOf(spriteTone(c as never))),
    );
    const a = paintCallArt("agents", 320, 180);
    let middle = 0;
    for (let y = Math.ceil(180 * 0.18) + 1; y < 180; y++)
      for (let x = Math.ceil(320 * 0.3); x < Math.floor(320 * 0.7); x++) if (bodies.has(a[y * 320 + x] ?? 0)) middle++;
    expect(middle).toBe(0);
  });
});
