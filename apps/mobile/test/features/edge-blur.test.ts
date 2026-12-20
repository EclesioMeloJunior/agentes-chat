import { describe, expect, test } from "bun:test";
import { edgeStrengths, edgeWash } from "../../src/ui/edge-blur";

describe("the conversation's soft edge under the bar and the field", () => {
  test("the mask stays strong behind the status bar and fades through the name without a step at the bar", () => {
    // iPhone with a 59pt status bar, 54pt navigation bar, name down to 139pt, 8pt gap and 44pt fade.
    const band = 191;
    const mask = edgeStrengths("top", 59 / band);
    const at = (y: number) => mask[Math.round((y / band) * (mask.length - 1))] ?? -1;
    expect(at(0)).toBe(1);
    expect(at(59)).toBe(1);
    expect(at(85)).toBeGreaterThan(0.95);
    expect(at(113)).toBeGreaterThan(0.5);
    expect(at(139)).toBeLessThan(0.3);
    expect(at(170)).toBeLessThan(1 / 255);
    expect(at(band)).toBe(0);
    for (let i = 1; i < mask.length; i++) {
      const drop = (mask[i - 1] ?? 0) - (mask[i] ?? 0);
      expect(drop).toBeGreaterThanOrEqual(0);
      expect(drop).toBeLessThan(0.11);
    }
  });

  test("a rotated screen and the field over wallpaper fade to clear on the reading side", () => {
    for (const hold of [-1, 0, 0.2, 0.4, 2]) {
      const top = edgeStrengths("top", hold);
      const bottom = edgeStrengths("bottom", hold);
      expect([top[0], top.at(-1)]).toEqual([1, 0]);
      expect([bottom[0], bottom.at(-1)]).toEqual([0, 1]);
      expect([...top, ...bottom].every((alpha) => alpha >= 0 && alpha <= 1)).toBe(true);
    }
  });

  test("the wash is strongest on the edge, still strong where it holds and gone at the band's far end", () => {
    const top = edgeWash("top", 0.4);
    expect(top.locations).toEqual([0, 0.4, 1]);
    expect(top.alphas[0]).toBeGreaterThan(top.alphas[1]);
    expect(top.alphas[1]).toBeGreaterThan(0.7);
    expect(top.alphas[2]).toBe(0);
    // The bottom is the same band upside down: the gradient still runs from the band's top.
    const bottom = edgeWash("bottom", 0.4);
    expect(bottom.locations).toEqual([0, 0.6, 1]);
    expect(bottom.alphas).toEqual([top.alphas[2], top.alphas[1], top.alphas[0]]);
  });

  test("a hold past the band never leaves the wash no room to fade out", () => {
    expect(edgeWash("top", 2).locations[1]).toBe(0.9);
    expect(edgeWash("top", -1).locations[1]).toBe(0);
  });
});
