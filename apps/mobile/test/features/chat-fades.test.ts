import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chatScreenSource } from "./chat-screen-source";

const src = (path: string) => readFileSync(join(import.meta.dir, "../../src", path), "utf8");

test("the composer's box fades in in a short band at its top, solid under its first line, unless the field is glass with nothing over it", () => {
  const wall = src("features/chat/ChatWallpaper.tsx");
  expect(wall).toContain("export const DOCK_FADE = 16;");
  // Over a background: clear to solid in the ground's first points (from the box's top, or where the box says its
  // ground starts on the glass), never down a third of the box.
  expect(wall).toContain('const UNDER_ALPHA = ["rgba(0,0,0,0)", "rgba(0,0,0,1)"];');
  expect(wall).toContain("const fadeFrom = useDerivedValue(() => vec(0, from ? from.get() : 0), [from]);");
  expect(wall).toContain("() => vec(0, (from ? from.get() : 0) + (fade ? fade.get() : DOCK_FADE)),");
  expect(wall).toContain("<LinearGradient start={fadeFrom} end={fadeTo} colors={UNDER_ALPHA} />");
  expect(wall).not.toContain("positions={[0, 0.3, 1]}");
  // On the page's own color: the band (`DOCK_FADE` unless the field is glass with nothing over it), then the page.
  const chat = chatScreenSource();
  expect(chat).toMatch(
    /<Animated\.View style=\{fadeBand\}>\s*<LinearGradient colors=\{\[withOpacity\(c\.bg, 0\), c\.bg\]\} style=\{styles\.grow\} \/>\s*<\/Animated\.View>/,
  );
  expect(chat).toContain("const fade = useSharedValue(DOCK_FADE);");
  expect(chat).toContain("const fadeBand = useAnimatedStyle(() => ({ height: fade.get() }));");
  expect(chat).not.toContain("locations={[0, 0.3, 1]}");
});

test("the top is solid through the bar and fades only under it", () => {
  const chat = chatScreenSource();
  expect(chat).toContain(
    "const topFadeSolid = headerHeight > 0 ? Math.min(1, headerHeight / (headerHeight + 28)) : 0;",
  );
  expect(chat).toContain("colors={[c.bg, c.bg, withOpacity(c.bg, 0)]}");
  expect(chat).toContain("locations={[0, topFadeSolid, 1]}");
  const wall = src("features/chat/ChatWallpaper.tsx");
  expect(wall).toContain('const BAND_ALPHA = ["rgba(0,0,0,1)", "rgba(0,0,0,1)", "rgba(0,0,0,0)"];');
  expect(wall).toContain("positions={[0, from, 1]}");
});

test("on Android the top is Material 3's opaque bar: a solid band in the bars' tone, exactly the bar's height", () => {
  const chat = chatScreenSource();
  expect(chat).toContain('const OPAQUE_BAR = Platform.OS === "android";');
  expect(chat).toMatch(
    /const barBand = OPAQUE_BAR \? \(\s*<View pointerEvents="none" style=\{\[styles\.topFade, \{ height: headerHeight, backgroundColor: c\.chrome \}\]\} \/>\s*\) : null;/,
  );
  // In place of both the fade and a background's band (over a background too, no 28 points of fade under it); iOS
  // keeps them.
  const top = chat.slice(chat.indexOf("{!hasPin ? ("), chat.indexOf("styles.topFade, { height: headerHeight + 28 }"));
  expect(top).toMatch(/OPAQUE_BAR \? \(\s*barBand\s*\) : walled && wallSize \? \(\s*<WallpaperBand/);
  expect(top).toContain("band={headerHeight + 28}");
  // A pinned mission's card stands under the same band, the first thing in its box under the bar.
  expect(chat).toMatch(/paddingTop: headerHeight \}\}>\s*\{barBand\}/);
});
