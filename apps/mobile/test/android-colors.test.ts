import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contrastRatio } from "../src/lib/nav";
import { appColors, appShadows, cardEdge, sheetColors } from "../src/ui/palette";

const SCHEMES = ["light", "dark"] as const;
/** A ring: a layer with no blur that only spreads (the hairline edge iOS draws around a raised surface). */
const ring = (l: { blur: number; spread: number }) => l.blur === 0 && l.spread > 0;

describe("Android's colors (Material 3's roles where iOS's system colors stood)", () => {
  test("secondary words and a row's marks in the muted ink, badges in the theme's danger; nothing else moves", () => {
    for (const scheme of SCHEMES) {
      const ios = appColors(scheme);
      const android = appColors(scheme, "android");
      expect([android.label2, android.label3, android.badge]).toEqual([ios.muted, ios.muted, ios.danger]);
      // The bars' tone, the press, the separator and every other color stay as they are.
      expect({ ...android, label2: "", label3: "", badge: "" }).toEqual({ ...ios, label2: "", label3: "", badge: "" });
      // iOS keeps its system colors.
      expect(appColors(scheme, "ios")).toEqual(ios);
    }
  });

  test("a row's value and its small line keep 4.5:1 on every page, card and sheet", () => {
    for (const scheme of SCHEMES) {
      const c = appColors(scheme, "android");
      const sheet = sheetColors(c, scheme);
      for (const behind of [c.bg, c.raised, c.grouped, sheet.bg, sheet.raised])
        expect({ scheme, behind, ok: contrastRatio(c.label2, behind) >= 4.5 }).toEqual({ scheme, behind, ok: true });
    }
  });
});

describe("Android's elevations (Material 3's: no ring, no inset highlight)", () => {
  test("the same shadows without iOS's ring, and no top highlight", () => {
    for (const scheme of SCHEMES) {
      const ios = appShadows(scheme);
      const android = appShadows(scheme, "android");
      expect(android.top).toEqual([]);
      for (const level of ["e1", "e2", "e3"] as const) {
        expect(android[level]).toEqual(ios[level].filter((l) => !ring(l)));
        expect(android[level].length).toBeGreaterThan(0);
        expect(android[level].some(ring)).toBe(false);
      }
      // iOS keeps its ring and highlight.
      expect(appShadows(scheme, "ios")).toEqual(ios);
      expect(ios.e1.some(ring)).toBe(true);
      expect(ios.top.length).toBe(1);
    }
  });

  test("no cards' edge on Android; iOS keeps its ring as an outline", () => {
    for (const scheme of SCHEMES) {
      expect(cardEdge(scheme, "android")).toBeNull();
      expect(cardEdge(scheme, "ios")).toEqual(cardEdge(scheme));
      expect(cardEdge(scheme)).not.toBeNull();
    }
  });

  test("the theme takes the colors and elevations of the system it runs on", () => {
    const theme = readFileSync(join(import.meta.dir, "../src/ui/theme.tsx"), "utf8");
    expect(theme).toContain('const os: OS = Platform.OS === "android" ? "android" : "ios";');
    expect(theme).toContain("const s = appShadows(scheme, os);");
    expect(theme).toContain("colors: appColors(scheme, os),");
  });
});
