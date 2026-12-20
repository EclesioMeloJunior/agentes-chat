import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createFrameClock } from "../src/agent/clock";

function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const intervals = new Map<number, { fn: () => void; ms: number }>();
  return {
    timers: {
      now: () => now,
      setInterval: (fn: () => void, ms: number) => {
        const id = nextId++;
        intervals.set(id, { fn, ms });
        return id;
      },
      clearInterval: (id: unknown) => {
        intervals.delete(id as number);
      },
    },
    advance(ms: number) {
      now += ms;
      for (const i of [...intervals.values()]) i.fn();
    },
    get count() {
      return intervals.size;
    },
    get ms() {
      return [...intervals.values()][0]?.ms;
    },
  };
}

test("the clock runs only while someone listens and the app is active", () => {
  const f = fakeTimers();
  const clock = createFrameClock(25, f.timers);
  expect(clock.running).toBe(false);
  const seen: number[] = [];
  const off = clock.subscribe((t) => seen.push(t));
  expect(clock.running).toBe(true);
  expect(f.ms).toBe(40);
  f.advance(1000);
  expect(seen).toEqual([1]);
  clock.setPaused(true);
  expect(f.count).toBe(0);
  clock.setPaused(false);
  expect(f.count).toBe(1);
  off();
  expect(clock.running).toBe(false);
  expect(f.count).toBe(0);
});

test("one timer for many listeners", () => {
  const f = fakeTimers();
  const clock = createFrameClock(25, f.timers);
  const a = clock.subscribe(() => {});
  const b = clock.subscribe(() => {});
  expect(f.count).toBe(1);
  a();
  expect(f.count).toBe(1);
  b();
  expect(f.count).toBe(0);
});

test("a hold stops the clock until every hold is released (a screen sliding in)", () => {
  const f = fakeTimers();
  const clock = createFrameClock(25, f.timers);
  clock.subscribe(() => {});
  clock.subscribe(() => {}, true);
  const sliding = clock.hold();
  const again = clock.hold();
  expect(f.count).toBe(0);
  sliding();
  // Released twice counts once: the other slide still holds it.
  sliding();
  expect(f.count).toBe(0);
  again();
  expect(f.count).toBe(1);
  // The app's own pause still wins over no holds.
  clock.setPaused(true);
  expect(f.count).toBe(0);
});

test("a list moving holds the idle faces, never an agent at work", () => {
  const f = fakeTimers();
  const clock = createFrameClock(25, f.timers);
  const idle: number[] = [];
  const working: number[] = [];
  clock.subscribe((t) => idle.push(t));
  const stopWork = clock.subscribe((t) => working.push(t), true);
  const scrolling = clock.holdIdle();
  f.advance(1000);
  expect(idle).toEqual([]);
  expect(working).toEqual([1]);
  scrolling();
  // Released twice counts once.
  scrolling();
  f.advance(1000);
  expect(idle).toEqual([2]);
  expect(working).toEqual([1, 2]);
  // Only idle faces listening: a list moving stops the timer itself.
  stopWork();
  clock.holdIdle();
  expect(f.count).toBe(0);
  // A screen sliding in holds the ones at work too.
  clock.subscribe((t) => working.push(t), true);
  expect(f.count).toBe(1);
  const sliding = clock.hold();
  expect(f.count).toBe(0);
  sliding();
  expect(f.count).toBe(1);
  // The faces at work subscribe as such, and both lists hold only the idle ones.
  const avatar = readFileSync(join(import.meta.dir, "../src/agent/AgentAvatar.tsx"), "utf8");
  expect(avatar).toContain('const atWork = mode === "run" || mode === "think";');
  expect(avatar).toContain("return frameClock.subscribe(show, atWork);");
  const live = readFileSync(join(import.meta.dir, "../src/agent/live.tsx"), "utf8");
  expect(live).toContain("if (!release.current) release.current = frameClock.holdIdle();");
  expect(live).toContain("if (!slideRelease) slideRelease = frameClock.hold();");
});

test("a face's sky is drawn once and every still face is kept, not recorded again on the next mount", () => {
  const src = readFileSync(join(import.meta.dir, "../src/agent/AgentAvatar.tsx"), "utf8");
  expect(src).toContain("return kept(skies, ");
  expect(src).toContain("{ gaze, bodyless, sky: false, px },");
  expect(src).toContain("const still = useMemo(() => kept(stills, faceKey, () => draw(STILL_T)), [faceKey, draw]);");
});

test("living faces wait for the launch, and a living face's frames reach its canvas with no render of its own", () => {
  const src = readFileSync(join(import.meta.dir, "../src/agent/AgentAvatar.tsx"), "utf8");
  expect(src).not.toContain("useFrameTime");
  expect(src).toContain("const running = live && !reduced && !paused && awake;");
  // The frame is kept by the face and the moment: the same agent at the same size in two places records it once.
  expect(src).toMatch(/moving\.value = kept\(frames, `\$\{faceKey\}\|\$\{t\}`, \(\) => draw\(t\), FRAMES_KEPT\);/);
  expect(src).toContain("<Picture picture={running ? moving : still} />");
  const live = readFileSync(join(import.meta.dir, "../src/agent/live.tsx"), "utf8");
  expect(live).toContain("const FACES_WAKE_MS = 1500;");
  expect(live).toMatch(/afterLaunch\(\(\) => \{\s*setTimeout\(\(\) => \{\s*facesAwake = true;/);
  // A sticker's frames go the same way, at its own rate.
  const sticker = readFileSync(join(import.meta.dir, "../src/agent/StickerCanvas.tsx"), "utf8");
  expect(sticker).not.toContain("useFrameTime");
  expect(sticker).toContain("<Picture picture={playing ? frame : still} />");
  expect(sticker).toContain("const stepOf = (now: number) => Math.floor(now * STICKER_FPS) / STICKER_FPS;");
  // Mounted moving, the first frame is the clock's, never the still one for a frame.
  expect(src).toContain("show(firstAt.current ?? frameClock.time());");
  expect(sticker).toContain("let step = firstStep.current;");
});

test("whether an agent at work holds still is told at once and on each change, listened to or not", () => {
  const f = fakeTimers();
  const clock = createFrameClock(25, f.timers);
  const seen: boolean[] = [];
  const off = clock.watchStill((still) => seen.push(still));
  expect(seen).toEqual([false]);
  // A list moving never holds it.
  const scrolling = clock.holdIdle();
  expect(seen).toEqual([false]);
  scrolling();
  const sliding = clock.hold();
  const again = clock.hold();
  sliding();
  again();
  clock.setPaused(true);
  clock.setPaused(true);
  clock.setPaused(false);
  expect(seen).toEqual([false, true, false, true, false]);
  // No frame listener: the frames never ran, and holding still was told all the same.
  expect(f.count).toBe(0);
  off();
  clock.hold();
  expect(seen).toHaveLength(5);
  // The UI thread's mirror of it, read by the aura's clock on each frame.
  const live = readFileSync(join(import.meta.dir, "../src/agent/live.tsx"), "utf8");
  expect(live).toContain("export const workStill = makeMutable(false);");
  expect(live).toContain("workStill.value = still;");
  expect(live).not.toContain("workStill.value !==");
});

test("a face mounting during a push can use its still frame until all holds end", () => {
  const f = fakeTimers();
  const clock = createFrameClock(25, f.timers);
  expect(clock.still).toBe(false);
  const idle = clock.holdIdle();
  expect(clock.still).toBe(false);
  expect(clock.idleHeld).toBe(true);
  const push = clock.hold();
  const frames: number[] = [];
  const stop = clock.subscribe((t) => frames.push(t), true);
  expect(clock.still).toBe(true);
  expect(f.count).toBe(0);
  clock.setPaused(true);
  push();
  expect(clock.still).toBe(true);
  clock.setPaused(false);
  expect(clock.still).toBe(false);
  expect(f.count).toBe(1);
  idle();
  expect(clock.idleHeld).toBe(false);
  stop();
  expect(f.count).toBe(0);
});

test("a face is drawn in the screen's pixels, so the eyes' thinnest line stays thin on a small face", () => {
  const src = readFileSync(join(import.meta.dir, "../src/agent/AgentAvatar.tsx"), "utf8");
  expect(src).toContain("const px = PixelRatio.get();");
  expect(src).toContain("rec.scale(1 / px, 1 / px);");
  expect(src).toContain("drawAgent(asCtx(rec), box.x * px, box.y * px, box.inner * px, {");
});
