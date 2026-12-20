import { describe, expect, test } from "bun:test";
import {
  callPose,
  eyeShapes,
  followLevel,
  GESTURE_SECONDS,
  gesturePose,
  levelSquash,
  type Pose,
} from "../src/agent/engine.js";
import { agentMotion, agentReactionOf, playAgentReaction } from "../src/agent/live";

const base: Pose = { turn: [0.2, -0.1], squash: 0.1, blink: false };

describe("a nod", () => {
  test("goes down first, back past level, and settles by its end", () => {
    const peak = gesturePose("nod", GESTURE_SECONDS.nod * 0.2, 0.15);
    expect(peak?.turn[1]).toBeGreaterThan(0);
    const back = gesturePose("nod", GESTURE_SECONDS.nod * 0.7, 0.15);
    expect(back?.turn[1]).toBeLessThan(0);
    expect(Math.abs(gesturePose("nod", GESTURE_SECONDS.nod, 0.15)?.turn[1] ?? 1)).toBeLessThan(1e-9);
    expect(gesturePose("nod", GESTURE_SECONDS.nod + 0.01, 0.15)).toBeNull();
  });

  test("its size follows the amplitude the call sends", () => {
    const at = GESTURE_SECONDS.nod * 0.2;
    const small = gesturePose("nod", at, 0.12)?.turn[1] ?? 0;
    const big = gesturePose("nod", at, 0.18)?.turn[1] ?? 0;
    expect(big / small).toBeCloseTo(1.5);
    expect(big).toBeLessThan(0.6);
  });

  test("lasts less than a second, a shake and a wave a little longer, the inhale a quarter second", () => {
    expect(GESTURE_SECONDS.nod).toBeLessThan(1);
    expect(GESTURE_SECONDS.shake).toBeGreaterThan(GESTURE_SECONDS.nod);
    expect(GESTURE_SECONDS.wave).toBeGreaterThan(GESTURE_SECONDS.shake);
    expect(GESTURE_SECONDS.inhale).toBe(0.25);
  });
});

describe("other gestures", () => {
  test("a shake turns side to side, never up or down", () => {
    const xs = [0.1, 0.3, 0.6].map(
      (d) => gesturePose("shake", GESTURE_SECONDS.shake * d, 0.15)?.turn ?? ([0, 0] as const),
    );
    expect(xs.some(([x]) => (x ?? 0) > 0)).toBe(true);
    expect(xs.some(([x]) => (x ?? 0) < 0)).toBe(true);
    for (const [, y] of xs) expect(y).toBe(0);
  });

  test("a wave is happy and hops at the start", () => {
    const start = gesturePose("wave", 0.1);
    expect(start?.expression).toBe("happy");
    expect(start?.hop).toBeGreaterThan(0);
    expect(gesturePose("wave", 1)?.hop).toBe(0);
  });

  test("the inhale draws the body up (stretch) and lifts the chin", () => {
    const mid = gesturePose("inhale", GESTURE_SECONDS.inhale / 2);
    expect(mid?.squash).toBeLessThan(-0.5);
    expect(mid?.turn[1]).toBeLessThan(0);
  });
});

describe("speaking", () => {
  test("level to squash: nothing under the hum, rising, up to 0.5", () => {
    expect(levelSquash(0)).toBe(0);
    expect(levelSquash(0.02)).toBe(0);
    expect(levelSquash(0.05)).toBeGreaterThan(0.1);
    expect(levelSquash(0.1)).toBeGreaterThan(levelSquash(0.05));
    expect(levelSquash(0.27)).toBeCloseTo(0.5);
    expect(levelSquash(1)).toBe(0.5);
  });

  test("the level rises in about 30 ms and falls in about 120 ms", () => {
    expect(followLevel(0, 1, 30)).toBeCloseTo(1 - Math.exp(-1));
    expect(followLevel(1, 0, 120)).toBeCloseTo(Math.exp(-1));
    expect(followLevel(0, 1, 30)).toBeGreaterThan(1 - followLevel(1, 0, 30));
    expect(followLevel(0.4, 0.4, 20)).toBe(0.4);
  });

  test("a speaking agent squashes and its eyes swell", () => {
    const { pose } = callPose(base, { level: 0.2 });
    expect(pose.squash).toBeCloseTo(levelSquash(0.2));
    expect(pose.pulse).toBeGreaterThan(0.5);
    const [still] = eyeShapes("round", { ...pose, pulse: 0 });
    const [swollen] = eyeShapes("round", pose);
    expect(swollen?.h ?? 0).toBeGreaterThan(still?.h ?? 0);
    // The eye grows round its own centre.
    expect((swollen?.y ?? 0) + (swollen?.h ?? 0) / 2).toBeCloseTo((still?.y ?? 0) + (still?.h ?? 0) / 2);
  });

  test("silent, it keeps its own breath", () => {
    expect(callPose(base, { level: 0 }).pose.squash).toBe(0.1);
  });
});

describe("gaze", () => {
  test("turns the head toward the tile, the eyes a little with it", () => {
    const { pose } = callPose(base, { gaze: [-0.8, 0.3] });
    expect(pose.turn).toEqual([-0.8, 0.3]);
    expect(pose.look?.[0]).toBeLessThan(0);
    expect(callPose(base, { gaze: [3, -3] }).pose.turn).toEqual([1, -1]);
  });

  test("null: the agent keeps its own idle turn", () => {
    expect(callPose(base, { gaze: null }).pose.turn).toEqual([0.2, -0.1]);
  });

  test("a gesture adds to where the agent looks", () => {
    const at = GESTURE_SECONDS.nod * 0.2;
    const { pose } = callPose(base, { gaze: [0.5, 0], gesture: { kind: "nod", elapsed: at, amp: 0.15 } });
    expect(pose.turn?.[0]).toBe(0.5);
    expect(pose.turn?.[1]).toBeCloseTo(gesturePose("nod", at, 0.15)?.turn[1] ?? 0);
  });
});

describe("reduced motion", () => {
  test("keeps the eyes and the gaze, drops the nods, the squash and the swell", () => {
    const { pose, hop } = callPose(base, {
      gaze: [0.4, 0],
      level: 0.3,
      gesture: { kind: "nod", elapsed: 0.15, amp: 0.18 },
      still: true,
    });
    expect(pose.turn).toEqual([0.4, 0]);
    // The pose it holds keeps its own squash: still agents outside a call look as they always did.
    expect(pose.squash).toBe(base.squash);
    expect(pose.pulse).toBeUndefined();
    expect(hop).toBe(0);
  });

  test("a wave keeps its happy eyes", () => {
    expect(callPose(base, { gesture: { kind: "wave", elapsed: 0.3 }, still: true }).pose.expression).toBe("happy");
  });

  test("an agent in a call stands still too", () => {
    const on = { sight: "present", reduced: true, reacting: false, gazing: false, hovered: false, live: true } as const;
    expect(agentMotion("idle", on)).toBe("still");
  });
});

describe("in the live loop", () => {
  const on = { sight: "present", reduced: false, reacting: false, gazing: false, hovered: false } as const;

  test("an agent in a call moves even with nobody at the keys", () => {
    expect(agentMotion("idle", on)).toBe("still");
    expect(agentMotion("idle", { ...on, live: true })).toBe("full");
    expect(agentMotion("idle", { ...on, sight: "idle", live: true })).toBe("full");
    expect(agentMotion("idle", { ...on, sight: "away", live: true })).toBe("rest");
    expect(agentMotion("idle", { ...on, sight: "hidden", live: true })).toBe("still");
  });

  test("a gesture plays for its own length, with its amplitude", () => {
    playAgentReaction("tile-a", "nod", 0.17);
    expect(agentReactionOf("tile-a")).toMatchObject({ kind: "nod", amp: 0.17 });
  });
});
