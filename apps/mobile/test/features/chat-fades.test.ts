import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DOCK_FADE, dockFade } from "../../src/features/chat/dock-height";
import { headerFade, LIST_TOP_GAP } from "../../src/features/chat/screen/who-logic";
import { chatScreenSource } from "./chat-screen-source";

const src = (path: string) => readFileSync(join(import.meta.dir, "../../src", path), "utf8");

test("the composer's box fades in in a short band at its top, solid under its first line", () => {
  const wall = src("features/chat/ChatWallpaper.tsx");
  expect(DOCK_FADE).toBe(16);
  // Over a background: clear to solid in the ground's first points from the box's top, never down a third of the box.
  expect(wall).toContain('const UNDER_ALPHA = ["rgba(0,0,0,0)", "rgba(0,0,0,1)"];');
  expect(wall).toContain("const UNDER_TO = vec(0, DOCK_FADE);");
  expect(wall).toContain("<LinearGradient start={UNDER_FROM} end={UNDER_TO} colors={UNDER_ALPHA} />");
  expect(wall).not.toContain("positions={[0, 0.3, 1]}");
});

test("the glass composer never paints over the conversation, including with a working line", () => {
  expect(dockFade({ lead: true, glass: true })).toBeNull();
  expect(dockFade({ lead: false, glass: true })).toBeNull();
});

test("solid fields keep their reach, and the working line stays clear", () => {
  expect(dockFade({ lead: true, glass: false })).toEqual({ top: -32, height: 48 });
  expect(dockFade({ lead: false, glass: false })).toEqual({ top: 0, height: 16 });
});

test("a thread covers scrolling messages behind the entire title and clears before the first row", () => {
  for (const [status, bar] of [
    [0, 32],
    [20, 64],
    [59, 103],
    [59, 113],
    [62, 116],
  ] as const) {
    const { band, hold } = headerFade(bar, status, true);
    expect(hold * band).toBeCloseTo(bar);
    expect(band).toBeGreaterThan(bar);
    expect(band).toBeLessThanOrEqual(bar + LIST_TOP_GAP);
  }
  expect(headerFade(0, 59, true)).toEqual({ band: 0, hold: 0 });
});

test("a conversation with portraits keeps its gradual blur through the name", () => {
  const { band, hold } = headerFade(147, 59, false);
  expect(hold * band).toBeCloseTo(59);
  expect(band).toBe(191);
});

test("on iOS the floating day stays above the conversation's soft edge", () => {
  const chat = chatScreenSource();
  // Drawn by the list under its floating day, which stays sharp over it; by the screen while the list is away or its
  // skeleton stands over it.
  expect(chat).toMatch(/\{topEdge \?\? null\}\s*<DayPill /);
  expect(chat).toContain("const edgeInList = !loading && listUp && !skeleton;");
  expect(chat).toContain("topEdge={edgeInList && !hasPin ? topEdge : null}");
  expect(chat).toContain('<EdgeBlur edge="top" color={c.bg} hold={topHold} style={{ top: 0, height: topBand }} />');
  // Only the wallpaper needs a separate blur at the bottom.
  expect(chat).toContain(
    '<EdgeBlur edge="bottom" color={c.bg} hold={0} wash={false} style={StyleSheet.absoluteFill} />',
  );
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
  // In place of both the soft edge and a background's band (over a background too, no edge under it); iOS keeps them.
  expect(chat).toContain("OPAQUE_BAR ? null : walled && wallSize ? (");
  expect(chat).toContain("const underBar = hasPin ? null : OPAQUE_BAR ? barBand : edgeInList ? null : topEdge;");
  expect(chat).toContain("band={topBand}");
  // A pinned mission's card stands under the same band, the first thing in its box under the bar.
  expect(chat).toMatch(/paddingTop: headerHeight \}\}>\s*\{barBand\}/);
});
