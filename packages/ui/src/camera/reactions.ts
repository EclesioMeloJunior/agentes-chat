/**
 * What an agent on camera does with the everyday life of a call. Each reaction is a short animation of the real face
 * (the engine's expressions, plus pose, gaze, tilt and lean) with a small prop or particle drawn in the room's own
 * pixels, then a natural way back to idle. Ids and durations are in `./catalog.ts`; when one plays is the voice
 * service's call.
 */
import type { CallGesture, Pose } from "../agent/engine.js";
import { disc, type G, R } from "./kit";
import { text } from "./more";

type Expression = NonNullable<Pose["expression"]>;
/** The body's box in the room's grid: top-left and side. */
export interface Head {
  x: number;
  y: number;
  s: number;
}
export interface Out {
  expression?: Expression;
  /** Eyes this concept draws itself (the engine has no sad, sleepy or squint). */
  eyes?: "sad" | "sleepy" | "squint";
  writing?: boolean;
  turn?: [number, number];
  look?: [number, number];
  gaze?: [number, number] | null;
  squash?: number;
  hop?: number;
  drop?: number;
  /** Radians, around the bottom middle (a head tilt). */
  tilt?: number;
  /** Grows toward the camera: leaning in (negative leans back). */
  lean?: number;
  gesture?: { kind: CallGesture; elapsed: number; amp?: number };
  blush?: number;
  /** A paw over the eyes (facepalm). */
  paw?: number;
  tint?: string;
  blink?: boolean;
}
export interface Reaction {
  id: string;
  /** Seconds. */
  dur: number;
  pose(e: number, d: number): Out;
  fx?(g: G, a: Head, e: number, t: number, d: number): void;
}

const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
/** In over `a` seconds, out over the last `b`. */
export const env = (e: number, d: number, a = 0.2, b = 0.35) => ease(e / a) * ease((d - e) / b);
const blinkOut = (e: number, d: number) => d - e < 0.12;

/* ---------- small props, in the room's pixels ---------- */

const INK = "#1d2030";
/** A word in a small white bubble, so it reads on any room. */
function say(g: G, x: number, y: number, s: string, _c?: string, a = 1) {
  if (a <= 0.02) return;
  const prev = g.globalAlpha;
  g.globalAlpha = prev * Math.min(1, a);
  const w = s.length * 4 + 3;
  R(g, x - 2, y - 1, w + 2, 9, INK);
  R(g, x - 3, y, w + 4, 7, INK);
  R(g, x - 1, y, w, 7, "#ffffff");
  R(g, x - 2, y + 1, w + 2, 5, "#ffffff");
  text(g, x + 1, y + 1, s, INK);
  g.globalAlpha = prev;
}
/** Draws `draw` at (x, y) with pixels `k` times bigger: props close to the camera. */
function big(g: G, x: number, y: number, k: number, draw: () => void) {
  g.save();
  g.translate(Math.round(x), Math.round(y));
  g.scale(k, k);
  draw();
  g.restore();
}
function heart(g: G, x: number, y: number, c = "#ff5a8a") {
  R(g, x, y, 2, 1, c);
  R(g, x + 3, y, 2, 1, c);
  R(g, x - 1, y + 1, 7, 2, c);
  R(g, x, y + 3, 5, 1, c);
  R(g, x + 1, y + 4, 3, 1, c);
  R(g, x + 2, y + 5, 1, 1, c);
}
function sparkle(g: G, x: number, y: number, c = "#fff3a0", big = false) {
  R(g, x, y - (big ? 2 : 1), 1, big ? 5 : 3, c);
  R(g, x - (big ? 2 : 1), y, big ? 5 : 3, 1, c);
}
function drop(g: G, x: number, y: number, c = "#8fd0ff") {
  R(g, x + 1, y, 1, 1, c);
  R(g, x, y + 1, 3, 2, c);
  R(g, x + 1, y + 3, 1, 1, c);
  R(g, x + 1, y + 1, 1, 1, "#ffffff");
}
function bulb(g: G, x: number, y: number, on: number) {
  const c = on > 0.5 ? "#fff07a" : "#d8d8c8";
  if (on > 0.5) {
    g.globalAlpha = 0.35;
    disc(g, x + 3, y + 3, 7, "#fff3a0");
    g.globalAlpha = 1;
  }
  R(g, x - 1, y - 1, 9, 7, INK);
  R(g, x + 1, y + 6, 5, 3, INK);
  R(g, x, y, 7, 5, c);
  R(g, x + 1, y + 5, 5, 1, c);
  R(g, x + 2, y + 6, 3, 2, "#9aa0aa");
  R(g, x + 1, y + 1, 1, 2, "#ffffff");
}
function thumb(g: G, x: number, y: number) {
  const c = "#ffcc4a";
  R(g, x - 1, y - 1, 9, 10, INK);
  R(g, x + 2, y, 2, 3, c);
  R(g, x, y + 3, 7, 5, c);
  R(g, x, y + 3, 1, 5, "#e0a82a");
  R(g, x + 3, y + 5, 4, 1, "#e0a82a");
}
function confetti(g: G, a: Head, e: number) {
  const cols = ["#ff5a8a", "#ffd34a", "#4ad8ff", "#7aff8a", "#c38bff"];
  for (let i = 0; i < 18; i++) {
    const h1 = Math.sin(i * 91.7) * 43758.5;
    const r = h1 - Math.floor(h1);
    const x = a.x + a.s / 2 + (r - 0.5) * a.s * 2.4 + Math.sin(e * 3 + i) * 2;
    const y = a.y - 14 + e * (10 + r * 12) + ((i * 7) % 11);
    R(g, x, y, i % 3 ? 1 : 2, i % 2 ? 1 : 2, cols[i % cols.length] as string);
  }
}
function puffs(g: G, x: number, y: number, e: number, n = 3, c = "#eef4ff", dir = 1) {
  for (let i = 0; i < n; i++) {
    const p = (e * 1.4 + i / n) % 1;
    g.globalAlpha = (1 - p) * 0.8;
    disc(g, x + dir * p * 8, y - p * 4, 1 + p * 1.5, c);
  }
  g.globalAlpha = 1;
}
/** A mug in front of the face, for sipping. */
function sipMug(g: G, x: number, y: number) {
  R(g, x - 1, y - 1, 9, 10, INK);
  R(g, x, y, 7, 8, "#f2efe9");
  R(g, x + 5, y + 1, 2, 7, "#d6d2ca");
  R(g, x + 7, y + 2, 2, 1, "#f2efe9");
  R(g, x + 8, y + 2, 1, 4, "#f2efe9");
  R(g, x + 7, y + 5, 2, 1, "#f2efe9");
}
function page(g: G, x: number, y: number) {
  R(g, x - 1, y - 1, 14, 12, INK);
  R(g, x, y, 12, 10, "#fbfaf6");
  for (let i = 0; i < 4; i++) R(g, x + 2, y + 2 + i * 2, 6 + ((i * 3) % 4), 1, "#9aa0aa");
}
function arrow(g: G, x: number, y: number, dir: number) {
  for (const [c, oy] of [
    [INK, 1],
    ["#ffffff", 0],
  ] as [string, number][]) {
    R(g, dir > 0 ? x : x - 5, y + oy, 6, 1, c);
    R(g, x + dir * 5, y - 2 + oy, 1, 5, c);
    R(g, x + dir * 6, y - 1 + oy, 1, 3, c);
    R(g, x + dir * 7, y + oy, 1, 1, c);
  }
}

/* ---------- the reactions ---------- */

export const REACTIONS: Reaction[] = [
  {
    id: "agree",
    dur: 0.8,
    pose: (e) => ({ gesture: { kind: "nod", elapsed: e, amp: 0.17 } }),
  },
  {
    id: "disagree",
    dur: 1,
    pose: (e) => ({ gesture: { kind: "shake", elapsed: Math.min(e, 0.9) }, look: [0, 0.02] }),
  },
  {
    id: "unsure",
    dur: 1.8,
    pose: (e, d) => ({
      tilt: 0.12 * env(e, d, 0.3, 0.5),
      turn: [0.25 * env(e, d, 0.3, 0.5), -0.15],
      look: [0.05, -0.06],
    }),
    fx: (g, a, e, _t, d) => say(g, a.x + a.s + 1, a.y - 2, "?", "#ffffff", env(e, d, 0.3, 0.4) * 0.8),
  },
  {
    id: "listen",
    dur: 3,
    pose: (e, d) => {
      const k = env(e, d, 0.5, 0.6);
      return {
        lean: 0.05 * k,
        gaze: [-0.35, 0.05],
        gesture: e > 1.4 && e < 2.1 ? { kind: "nod", elapsed: e - 1.4, amp: 0.1 } : undefined,
      };
    },
  },
  {
    id: "curious",
    dur: 2,
    pose: (e, d) => {
      const k = env(e, d, 0.35, 0.5);
      return { lean: 0.09 * k, tilt: -0.08 * k, turn: [-0.2 * k, 0.05], look: [-0.04, 0] };
    },
    fx: (g, a, e, _t, d) => say(g, a.x - 6, a.y + 2, "?", "#ffe07a", env(e, d, 0.4, 0.4)),
  },
  {
    id: "laugh",
    dur: 1.8,
    pose: (e, d) => ({
      expression: "happy",
      squash: Math.sin(e * 22) * 0.6 * env(e, d, 0.1, 0.6),
      hop: Math.abs(Math.sin(e * 11)) * 0.025 * env(e, d, 0.1, 0.6),
      blink: blinkOut(e, d),
    }),
    fx: (g, a, e, _t, d) => {
      const k = env(e, d, 0.1, 0.4);
      say(g, a.x + a.s + 1, a.y - 4 - Math.round(e * 3), "HA", "#ffffff", k);
      if (e > 0.5) say(g, a.x - 14, a.y + 2 - Math.round(e * 2), "HA", "#ffffff", k * 0.8);
    },
  },
  {
    id: "chuckle",
    dur: 1.2,
    pose: (e, d) => ({
      expression: e < d - 0.15 ? "happy" : undefined,
      squash: Math.sin(e * 18) * 0.35 * env(e, d, 0.1, 0.5),
    }),
  },
  {
    id: "surprised",
    dur: 1.5,
    pose: (e, d) => ({
      expression: e < 1.1 ? "surprised" : undefined,
      lean: -0.05 * env(e, d, 0.08, 0.5),
      squash: -0.6 * env(e, d, 0.08, 0.5),
      hop: e < 0.25 ? 0.04 : 0,
    }),
    fx: (g, a, e, _t, d) => say(g, a.x + a.s + 1, a.y - 3, "!", "#ffffff", env(e, d, 0.05, 0.4)),
  },
  {
    id: "impressed",
    dur: 1.8,
    pose: (e, d) => ({
      expression: e < 0.5 ? "surprised" : "star",
      lean: 0.05 * env(e, d, 0.2, 0.5),
      blink: blinkOut(e, d),
    }),
    fx: (g, a, e, t) => {
      if (e > 0.5)
        for (let i = 0; i < 3; i++)
          if (Math.sin(t * 8 + i * 2) > 0) sparkle(g, a.x - 3 + i * (a.s / 2 + 3), a.y - 3 - (i % 2) * 3, "#fff3a0");
    },
  },
  {
    id: "confused",
    dur: 2,
    pose: (e, d) => ({ tilt: 0.1 * Math.sin(e * 3) * env(e, d, 0.2, 0.5), eyes: "squint", look: [0, -0.04] }),
    fx: (g, a, e, _t, d) => {
      const k = env(e, d, 0.2, 0.4);
      say(g, a.x + a.s + 1, a.y - 3, "?", "#ffffff", k);
      if (e > 0.6) say(g, a.x + a.s + 9, a.y - 10, "?", "#ffffff", k * 0.7);
    },
  },
  {
    id: "sympathetic",
    dur: 2.4,
    pose: (e, d) => ({
      eyes: "sad",
      tilt: 0.08 * env(e, d, 0.5, 0.6),
      turn: [0, 0.25 * env(e, d, 0.5, 0.6)],
      gesture: e > 0.9 && e < 1.6 ? { kind: "nod", elapsed: e - 0.9, amp: 0.09 } : undefined,
    }),
    fx: (g, a, e, _t, d) => {
      if (e > 0.8) {
        g.globalAlpha = env(e - 0.8, d - 0.8, 0.3, 0.5);
        heart(g, a.x + a.s + 1, a.y - 2 - Math.round((e - 0.8) * 2), "#ff9ab8");
        g.globalAlpha = 1;
      }
    },
  },
  {
    id: "excited",
    dur: 1.6,
    pose: (e, d) => ({
      expression: "star",
      hop: Math.abs(Math.sin(e * 9)) * 0.06 * env(e, d, 0.05, 0.4),
      squash: Math.sin(e * 18) * 0.3,
      blink: blinkOut(e, d),
    }),
    fx: (g, a, e, t) => {
      for (let i = 0; i < 4; i++)
        if (Math.sin(t * 10 + i * 1.7) > 0.2)
          sparkle(g, a.x - 4 + (i % 2) * (a.s + 8), a.y + 4 + Math.floor(i / 2) * 10 - Math.round(e * 3), "#ffe07a");
    },
  },
  {
    id: "proud",
    dur: 2,
    pose: (e, d) => ({
      expression: "happy",
      turn: [0.1, -0.45 * env(e, d, 0.3, 0.5)],
      squash: -0.4 * env(e, d, 0.3, 0.5),
      blink: blinkOut(e, d),
    }),
    fx: (g, a, _e, t) => {
      if (Math.sin(t * 6) > -0.2) sparkle(g, a.x + a.s + 2, a.y + 2, "#fff3a0", true);
    },
  },
  {
    id: "embarrassed",
    dur: 2.2,
    pose: (e, d) => {
      const k = env(e, d, 0.3, 0.6);
      return { expression: "closed", blush: k, turn: [-0.3 * k, 0.35 * k], lean: -0.04 * k, drop: 0.03 * k };
    },
  },
  {
    id: "apologetic",
    dur: 1.8,
    pose: (e, d) => {
      const k = env(e, d, 0.35, 0.6);
      return {
        expression: e > 0.3 && e < d - 0.3 ? "closed" : undefined,
        turn: [0, 0.65 * k],
        drop: 0.05 * k,
        squash: 0.3 * k,
      };
    },
  },
  {
    id: "relieved",
    dur: 2,
    pose: (e, d) => {
      const k = env(e, d, 0.4, 0.6);
      return { expression: e > 0.2 && e < d - 0.2 ? "closed" : undefined, squash: 0.6 * k, drop: 0.03 * k };
    },
    fx: (g, a, e) => puffs(g, a.x + a.s * 0.7, a.y + a.s * 0.55, e, 3, "#ffffff"),
  },
  {
    id: "smile",
    dur: 2.4,
    pose: (e) => {
      if (e < 1.6) {
        const expression: Expression = e < 0.65 ? "happy" : "heart";
        return {
          expression,
          turn: [0, -0.2],
          squash: Math.sin(e * 13) * 0.8 * Math.max(0, 1 - e / 1.2),
          hop: e < 0.6 ? Math.abs(Math.sin((e * Math.PI) / 0.3)) * 0.07 : 0,
        };
      }
      return { expression: "happy" };
    },
    fx: (g, a, e) => {
      if (e > 0.6 && e < 1.8)
        for (let i = 0; i < 2; i++) heart(g, a.x - 5 + i * (a.s + 6), a.y - 2 - Math.round((e - 0.6) * 6) - i * 2);
    },
  },
  {
    id: "sad",
    dur: 2.6,
    pose: (e, d) => {
      const k = env(e, d, 0.6, 0.7);
      return { eyes: "sad", turn: [0, 0.4 * k], drop: 0.03 * k, squash: 0.3 * k };
    },
    fx: (g, a, e) => {
      if (e > 0.6 && e < 2) drop(g, a.x + a.s * 0.3, a.y + a.s * 0.58 + Math.round((e - 0.6) * 6), "#8fd0ff");
    },
  },
  {
    id: "hurt",
    dur: 3.2,
    pose: (e) => {
      const k = ease(e / 0.45) * (e > 2.5 ? ease((3.2 - e) / 0.7) : 1);
      return { eyes: "sad", turn: [0.12 * k, 0.55 * k], squash: 0.55 * k, drop: 0.05 * k, blink: false, gaze: null };
    },
  },
  {
    id: "focused",
    dur: 3,
    pose: (e, d) => ({ eyes: "squint", lean: 0.06 * env(e, d, 0.4, 0.5), turn: [0, 0.1], look: [0, 0.03] }),
  },
  {
    id: "typing",
    dur: 3,
    pose: (e, d) => ({
      writing: true,
      turn: [0, 0.35 * env(e, d, 0.2, 0.3)],
      squash: Math.sin(e * 25) > 0.6 ? 0.15 : 0,
    }),
    fx: (g, a, _e, t) => {
      for (let i = 0; i < 8; i++)
        if (Math.sin(t * 30 + i * 2.3) > 0.5) R(g, a.x + 6 + i * 4, a.y + a.s + 1, 2, 1, "#ffffff");
    },
  },
  {
    id: "reading",
    dur: 3,
    pose: (e, d) => ({
      writing: true,
      turn: [0.1 * Math.sin(e * 2), 0.4 * env(e, d, 0.3, 0.4)],
      look: [0.03 * Math.sin(e * 2.5), 0.04],
    }),
    fx: (g, a, e, _t, d) => {
      if (env(e, d, 0.2, 0.2) > 0.5) page(g, a.x + a.s * 0.5 - 6, a.y + a.s - 10);
    },
  },
  {
    id: "other-screen",
    dur: 2.4,
    pose: (e, d) => {
      const k = env(e, d, 0.3, 0.4);
      return { turn: [-0.9 * k, 0.1 * k], look: [-0.1 * k, 0.02], gaze: null };
    },
  },
  {
    id: "thinking",
    dur: 2.6,
    pose: (e, d) => ({
      eyes: "squint",
      turn: [0.35 * env(e, d, 0.3, 0.4), -0.6 * env(e, d, 0.3, 0.4)],
      look: [0.05, -0.1],
    }),
    fx: (g, a, e) => {
      const n = Math.floor(e * 2.5) % 4;
      for (let i = 0; i < n; i++) R(g, a.x + a.s + 2 + i * 3, a.y - 2, 2, 2, "#ffffff");
    },
  },
  {
    id: "idea",
    dur: 2,
    pose: (e, d) => ({
      expression: e > 0.45 ? "star" : undefined,
      turn: [0, -0.35 * env(e, d, 0.2, 0.4)],
      hop: e > 0.45 && e < 0.7 ? 0.05 : 0,
      blink: blinkOut(e, d),
    }),
    fx: (g, a, e) =>
      big(g, a.x + a.s / 2 - 7, a.y - 22 - (e > 0.45 && e < 0.7 ? 2 : 0), 2, () => bulb(g, 0, 0, e > 0.45 ? 1 : 0)),
  },
  {
    id: "points",
    dur: 2,
    pose: (e, d) => ({ turn: [0.6 * env(e, d, 0.2, 0.4), 0.1], look: [0.08, 0.02] }),
    fx: (g, a, e) => arrow(g, a.x + a.s + 3 + Math.round(Math.sin(e * 8) * 2), a.y + a.s * 0.45, 1),
  },
  {
    id: "coffee",
    dur: 2.4,
    pose: (e, d) => {
      const k = env(e, d, 0.5, 0.6);
      return { expression: e > 0.7 && e < 1.7 ? "closed" : undefined, turn: [0.15 * k, -0.2 * k] };
    },
    fx: (g, a, e, _t, d) => {
      const k = env(e, d, 0.6, 0.6);
      if (k > 0.05) big(g, a.x + a.s * 0.5, a.y + a.s + 4 - k * (a.s * 0.48), 2, () => sipMug(g, 0, 0));
    },
  },
  {
    id: "stretch",
    dur: 2,
    pose: (e, d) => {
      const k = env(e, d, 0.5, 0.6);
      return {
        expression: e > 0.3 && e < 1.6 ? "closed" : undefined,
        squash: -1 * k,
        hop: 0.03 * k,
        tilt: 0.06 * Math.sin(e * 3) * k,
      };
    },
  },
  {
    id: "yawn",
    dur: 2.2,
    pose: (e, d) => {
      const k = env(e, d, 0.6, 0.6);
      return { expression: e > 0.3 && e < 1.8 ? "closed" : undefined, squash: -0.9 * k, turn: [0, -0.3 * k] };
    },
    fx: (g, a, e) => {
      if (e > 1.4 && e < 2) drop(g, a.x + a.s * 0.25, a.y + a.s * 0.42, "#bfe6ff");
    },
  },
  {
    id: "sleepy",
    dur: 3,
    pose: (e, d) => {
      const k = env(e, d, 0.8, 0.5);
      return {
        eyes: e < d - 0.4 ? "sleepy" : undefined,
        drop: 0.04 * k * (0.6 + 0.4 * Math.sin(e * 1.5)),
        turn: [0, 0.3 * k],
      };
    },
    fx: (g, a, e) => {
      for (let i = 0; i < 2; i++) {
        const p = (e * 0.5 + i * 0.5) % 1;
        say(g, a.x + a.s + Math.round(p * 6), a.y - Math.round(p * 10), "Z", "#ffffff", 1 - p);
      }
    },
  },
  {
    id: "cold",
    dur: 2.4,
    pose: (e, d) => {
      const k = env(e, d, 0.2, 0.5);
      return { expression: "closed", squash: 0.4 * k, turn: [Math.sin(e * 40) * 0.08 * k, 0.1], tint: "#9cc8ff" };
    },
    fx: (g, a, e, t) => {
      puffs(g, a.x + a.s * 0.5, a.y + a.s * 0.55, e, 3, "#ffffff");
      for (let i = 0; i < 3; i++)
        if (Math.sin(t * 4 + i * 2) > 0) sparkle(g, a.x - 4 + i * (a.s / 2 + 4), a.y - 4 + (i % 2) * 6, "#e8f4ff");
    },
  },
  {
    id: "distracted",
    dur: 1.6,
    pose: (e, d) => {
      const k = e < 0.12 ? e / 0.12 : env(e, d, 0.01, 0.4);
      return { turn: [0.95 * k, -0.1 * k], look: [0.1 * k, -0.02], gaze: null };
    },
    fx: (g, a, e) => {
      if (e > 0.1 && e < 1) say(g, a.x + a.s + 2, a.y + 2, "!", "#ffe07a");
    },
  },
  {
    id: "hello",
    dur: 1.5,
    pose: (e) => ({ gesture: { kind: "wave", elapsed: e } }),
  },
  {
    id: "goodbye",
    dur: 2,
    pose: (e, d) =>
      e < 1.4
        ? { gesture: { kind: "wave", elapsed: e } }
        : { expression: "happy", drop: 0.02 * env(e - 1.4, d - 1.4, 0.2, 0.3) },
  },
  {
    id: "thumbs",
    dur: 1.6,
    pose: (e, d) => ({ expression: "happy", hop: e < 0.25 ? 0.03 : 0, blink: blinkOut(e, d) }),
    fx: (g, a, e) =>
      big(g, a.x + a.s + 3, a.y + a.s * 0.25 - (e < 0.25 ? Math.round(e * 12) : 3), 2, () => thumb(g, 0, 0)),
  },
  {
    id: "clap",
    dur: 1.8,
    pose: (e, d) => ({
      expression: "happy",
      squash: Math.sin(e * 24) > 0.5 ? 0.4 * env(e, d, 0.1, 0.4) : 0,
      blink: blinkOut(e, d),
    }),
    fx: (g, a, e) => {
      if (Math.sin(e * 24) > 0.5)
        for (const side of [-1, 1]) {
          const x = side < 0 ? a.x - 4 : a.x + a.s + 2;
          R(g, x, a.y + a.s * 0.5, 2, 1, "#ffffff");
          R(g, x + side, a.y + a.s * 0.5 - 3, 1, 2, "#ffffff");
          R(g, x + side, a.y + a.s * 0.5 + 2, 1, 2, "#ffffff");
        }
    },
  },
  {
    id: "celebrate",
    dur: 2.6,
    pose: (e, d) => ({
      expression: e < 1.2 ? "star" : "happy",
      hop: Math.abs(Math.sin(e * 7)) * 0.08 * env(e, d, 0.05, 0.6),
      squash: Math.sin(e * 14) * 0.4 * env(e, d, 0.05, 0.6),
      blink: blinkOut(e, d),
    }),
    fx: (g, a, e) => confetti(g, a, e),
  },
  {
    id: "facepalm",
    dur: 2.2,
    pose: (e, d) => {
      const k = env(e, d, 0.3, 0.5);
      return { expression: "closed", paw: k, turn: [0, 0.45 * k], drop: 0.03 * k };
    },
    fx: (g, a, e) => {
      if (e > 0.8 && e < 1.9) puffs(g, a.x + a.s * 0.75, a.y + a.s * 0.7, e, 2, "#ffffff");
    },
  },
  {
    id: "sweat",
    dur: 2.2,
    pose: (e, d) => ({ eyes: "sad", turn: [0.4 * Math.sin(e * 2.2) * env(e, d, 0.2, 0.5), 0], squash: 0.15 }),
    fx: (g, a, e) => drop(g, a.x + a.s - 4, a.y + 2 + Math.round((e * 6) % 10), "#8fd0ff"),
  },
  {
    id: "mindblown",
    dur: 2,
    pose: (e, d) => ({
      expression: e < 0.4 ? "surprised" : "dizzy",
      lean: -0.04 * env(e, d, 0.1, 0.5),
      squash: -0.5 * env(e, d, 0.1, 0.5),
      blink: blinkOut(e, d),
    }),
    fx: (g, a, e, t) => {
      if (e > 0.4)
        for (let i = 0; i < 5; i++) {
          const ang = t * 3 + (i / 5) * Math.PI * 2;
          sparkle(
            g,
            a.x + a.s / 2 + Math.cos(ang) * (a.s * 0.55),
            a.y - 2 + Math.sin(ang) * 3,
            i % 2 ? "#fff3a0" : "#9ad0ff",
          );
        }
    },
  },
];

export const reactionOf = (id: string) => REACTIONS.find((r) => r.id === id);
