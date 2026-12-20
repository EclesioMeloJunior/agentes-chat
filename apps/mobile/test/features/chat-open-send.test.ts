import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openingDockHeight, rememberDockHeight } from "../../src/features/chat/dock-height";
import { placingEnd, REACH_LAST, REACH_SETTLED, reachOf } from "../../src/features/chat/screen/reach";
import { followAtEnd, listRevealMs, scrollMotion } from "../../src/features/chat/scroll";
import { chatScreenSource } from "./chat-screen-source";

const src = (path: string) => readFileSync(join(import.meta.dir, "../../src", path), "utf8");
const chat = chatScreenSource();

test("a conversation opens with the dock's room known before the list places its end", () => {
  // The height laid out last, or a one-line composer over the home indicator before any.
  expect(openingDockHeight(89)).toBe(89);
  rememberDockHeight(0);
  expect(openingDockHeight(89)).toBe(89);
  rememberDockHeight(121);
  expect(openingDockHeight(89)).toBe(121);
  expect(chat).toContain(
    "const boxHeight = useSharedValue(openingDockHeight(Math.max(insets.bottom, 10) + DOCK_LINE));",
  );
  expect(chat).toMatch(/boxHeight\.set\(height\);\s*rememberDockHeight\(height\);/);
  // The list's end starts there too, and the list is told as it mounts (the keyboard list's own report is a round trip
  // from the UI thread that landed after the list said it was placed: Legend List #586).
  expect(src("features/chat/list-end.ts")).toContain("const end = useSharedValue(() => box.get());");
  expect(chat).toMatch(/listRef\.current = list;\s*list\?\.reportContentInset\(\{ bottom: listEnd\.get\(\) \}\);/);
  expect(chat).toContain("ref={attachList}");
});

test("opening at its latest message, the list shows only once it sits at its end", () => {
  // Already at its end as it says it is placed: it shows at once. Not yet: three times over two frames, then the fade
  // (the list says it is placed a frame before iOS's last adjustment, Legend List #600).
  expect(chat).toMatch(/if \(typeof gap === "number" && Math\.abs\(gap\) < 1\) \{\s*show\(\);\s*return;\s*\}/);
  expect(chat).toMatch(
    /if \(!opensAtEnd\.current\) \{\s*show\(\);\s*return;\s*\}[\s\S]{0,1500}void listRef\.current\?\.scrollToEnd\(\{ animated: false \}\);\s*requestAnimationFrame\(\(\) => \{\s*(?:if \(PERF_BENCH\) endGap\("endGap1"\);\s*)?void listRef\.current\?\.scrollToEnd\(\{ animated: false \}\);\s*requestAnimationFrame\(\(\) => \{\s*(?:if \(PERF_BENCH\) endGap\("endGap2"\);\s*)?void listRef\.current\?\.scrollToEnd\(\{ animated: false \}\);\s*show\(\);/,
  );
  // Once: the fallback timer and the list's own word don't place it twice.
  expect(chat).toMatch(/if \(revealing\.current\) return;\s*revealing\.current = true;/);
  expect(chat).toContain("opensAtEnd.current = openFrom === null && !focusId;");
});

test("placed messages are fully visible during a push and with reduced motion", () => {
  expect(listRevealMs(scrollMotion(false), true)).toBe(0);
  expect(listRevealMs(scrollMotion(false), false)).toBe(80);
  expect(listRevealMs(scrollMotion(true), true)).toBe(0);
  expect(listRevealMs(scrollMotion(true), false)).toBe(0);
});

test("sending and following the end share the motion setting and never pull a reader out of history", () => {
  for (const reduced of [false, true]) {
    const movement = scrollMotion(reduced);
    expect(movement.animated).toBe(!reduced);
    expect(scrollMotion(reduced)).toBe(movement);
    expect(followAtEnd(movement, false, false)).toBe(movement);
    expect(followAtEnd(movement, true, false)).toBe(false);
    expect(followAtEnd(movement, false, true)).toBe(false);
    expect(followAtEnd(movement, true, true)).toBe(false);
  }
});

test("measuring the opening page keeps the tail still without interrupting sends or following an unread line", () => {
  const movement = scrollMotion(false);
  for (const step of [0, REACH_LAST - 1, REACH_LAST]) {
    const measuring = placingEnd(step, "last", "last", 0);
    expect(measuring).toBe(true);
    expect(followAtEnd(movement, false, false, measuring)).toBe(scrollMotion(true));
    expect(followAtEnd(movement, true, false, measuring)).toBe(false);
    expect(followAtEnd(movement, false, true, measuring)).toBe(false);
    expect(placingEnd(step, undefined, undefined, 0)).toBe(false);
    expect(placingEnd(step, undefined, "last", 0)).toBe(false);
    expect(placingEnd(step, "last", "next", 0)).toBe(false);
    expect(placingEnd(step, "last", "last", 1)).toBe(false);
  }
  const placed = placingEnd(REACH_SETTLED, "last", "last", 0);
  expect(placed).toBe(false);
  expect(followAtEnd(movement, false, false, placed)).toBe(movement);
  expect(followAtEnd(scrollMotion(true), false, false, placed)).toBe(scrollMotion(true));
});

test("the last expansion measures another screen before restoring animated follow", () => {
  const following = (step: number) =>
    followAtEnd(scrollMotion(false), false, false, placingEnd(step, "last", "last", 0));
  expect(reachOf(REACH_LAST - 1, 874)).toBe(437);
  expect(reachOf(REACH_LAST, 874)).toBe(874);
  expect(following(REACH_LAST)).toBe(scrollMotion(true));
  expect(reachOf(REACH_SETTLED, 874)).toBe(874);
  expect(following(REACH_SETTLED)).toBe(scrollMotion(false));
});

test("a message sent slides up into view in one motion and is there at once, whole", () => {
  // The dock growing or shrinking moves the list's end with a short ease, not at once.
  expect(src("features/chat/list-end.ts")).toContain(
    "end.set(previous === null ? next : withTiming(next, END_FOLLOW));",
  );
  // Meanwhile the keyboard list's instant shift for the growing dock is held, and a cover keeps its own hold.
  expect(chat).toMatch(
    /if \(glide === 0\) return;\s*if \(!covered\.current\) freeze\.value = true;\s*const timer = setTimeout\(\(\) => \{\s*setGlide\(0\);\s*if \(!covered\.current\) freeze\.value = false;\s*\}, GLIDE_MS\);/,
  );
  // My own words never fade in; someone else's still rise in, but in a file's sheet, which stays still over the file.
  expect(chat).toContain("const [risesIn] = useState(() => fresh && m.author.id !== meId);");
  expect(chat).toContain("<Animated.View entering={ENTER} style={litStyle}>");
  // The rows a scroll mounts (not fresh) are plain views, the same kind for the row's whole life.
  expect(chat).toContain("<View style={litStyle}>{parts}</View>");
});
