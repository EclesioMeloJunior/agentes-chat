/**
 * The drawing kit of an agent's camera rooms: everything is drawn procedurally on a 160×90 pixel grid with one clear
 * light, then scaled up crisp. Only the camera's lazy chunk imports this (see `./load.ts`).
 */
import { mixHex, spriteGrid } from "../agent/engine.js";
import { bayerAt } from "../sky/math";

export const W = 160;
export const H = 90;
/** Room each layer has past the frame, so the parallax never shows an edge. */
export const M = 6;
export type G = CanvasRenderingContext2D;

const mix = mixHex;
export const hh = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function R(g: G, x: number, y: number, w: number, h: number, c: string) {
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/** A dithered ramp through `tones`, top to bottom ("v") or left to right ("h"). */
export function grad(g: G, x: number, y: number, w: number, h: number, tones: string[], dir: "v" | "h" = "v") {
  const n = tones.length - 1;
  for (let j = 0; j < h; j++) {
    let run = -1;
    let start = 0;
    for (let i = 0; i <= w; i++) {
      let k = -1;
      if (i < w) {
        const f = dir === "v" ? (h > 1 ? j / (h - 1) : 0) : w > 1 ? i / (w - 1) : 0;
        k = Math.min(n, Math.floor(f * n + bayerAt(x + i, y + j)));
      }
      if (k !== run) {
        if (run >= 0) R(g, x + start, y + j, i - start, 1, tones[run] as string);
        run = k;
        start = i;
      }
    }
  }
}

export function disc(g: G, cx: number, cy: number, r: number, c: string) {
  g.fillStyle = c;
  const rr = Math.round(r);
  for (let dy = -rr; dy <= rr; dy++) {
    const half = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy)));
    g.fillRect(Math.round(cx - half), Math.round(cy + dy), half * 2 + 1, 1);
  }
}

/** A banded pool of light: stepped discs, brightest in the middle. */
export function glow(g: G, cx: number, cy: number, r: number, c: string, a: number, bands = 4) {
  const prev = g.globalAlpha;
  for (let b = bands; b >= 1; b--) {
    g.globalAlpha = (a / bands) * prev;
    disc(g, cx, cy, (r * b) / bands, c);
  }
  g.globalAlpha = prev;
}

const SPR = spriteGrid(9);
/** The product's small pixel agent (the skies' sprite), `k` pixels per sprite pixel. */
export function spr(g: G, x: number, y: number, body: string, eye = "#ffffff", k = 1, closed = false) {
  for (let sy = 0; sy < 9; sy++)
    for (let sx = 0; sx < 9; sx++) {
      const c = SPR[sy]?.[sx];
      if (!c || c === ".") continue;
      R(g, x + sx * k, y + sy * k, k, k, c === "o" && !closed ? eye : body);
    }
}

const GLYPH: Record<string, string[]> = {
  O: ["111", "101", "101", "101", "111"],
  N: ["101", "111", "111", "101", "101"],
  A: ["010", "101", "111", "101", "101"],
  I: ["111", "010", "010", "010", "111"],
  R: ["110", "101", "110", "101", "101"],
};
export function word(g: G, x: number, y: number, text: string, c: string) {
  let cx = x;
  for (const ch of text) {
    const rows = GLYPH[ch];
    if (rows)
      for (const [j, row] of rows.entries())
        for (const [i, b] of [...row].entries()) if (b === "1") R(g, cx + i, y + j, 1, 1, c);
    cx += ch === " " ? 2 : 4;
  }
}

export function clip(g: G, x: number, y: number, w: number, h: number, draw: () => void) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  draw();
  g.restore();
}

/** A window: what is outside, then its frame and a cross bar. */
export function windowAt(
  g: G,
  x: number,
  y: number,
  w: number,
  h: number,
  frame: string,
  outside: () => void,
  bars = 1,
) {
  clip(g, x, y, w, h, outside);
  R(g, x - 2, y - 2, w + 4, 2, frame);
  R(g, x - 2, y + h, w + 4, 3, frame);
  R(g, x - 2, y, 2, h, frame);
  R(g, x + w, y, 2, h, frame);
  for (let b = 1; b <= bars; b++) R(g, x + Math.round((w * b) / (bars + 1)) - 1, y, 1, h, frame);
}

export const GREENS = ["#1f4d33", "#2f6b3a", "#3f8a48", "#5aa85a", "#86c46e"];
/** A potted plant, its leaves lit from `light` (-1 left, 1 right). */
export function plant(g: G, x: number, y: number, s: number, light: number, pot = "#c26a4a") {
  const n = Math.round(7 + s * 2);
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i / (n - 1) - 0.5) * 2.2;
    const len = (7 + hh(i + s) * 6) * s;
    for (let k = 0; k <= len; k += 1.5) {
      const px = x + Math.cos(a) * k;
      const py = y - 1 + Math.sin(a) * k * 1.1;
      const lit = Math.cos(a) * light > 0.1 ? 3 : Math.cos(a) * light < -0.3 ? 1 : 2;
      const tone = k > len * 0.55 ? lit + 1 : lit;
      disc(g, px, py, k > len * 0.5 ? 1.6 * s : 1, GREENS[Math.min(4, tone)] as string);
    }
  }
  const pw = Math.round(6 * s);
  R(g, x - pw / 2, y, pw, Math.round(5 * s), pot);
  R(g, x - pw / 2 - 1, y, pw + 2, 1, mix(pot, "#ffffff", 0.25));
  R(g, light < 0 ? x + pw / 2 - 2 : x - pw / 2, y + 1, 2, Math.round(5 * s) - 1, mix(pot, "#000000", 0.25));
}

export function books(g: G, x: number, y: number, w: number, seed: number) {
  const tones = ["#c0504d", "#4f81bd", "#9bbb59", "#e3b448", "#8064a2", "#4bacc6", "#d27d48", "#6b6f78"];
  let cx = x;
  let i = 0;
  while (cx < x + w - 2) {
    const bw = 2 + Math.floor(hh(seed + i) * 2);
    const bh = 6 + Math.floor(hh(seed + i + 9) * 4);
    const c = tones[Math.floor(hh(seed + i * 3) * tones.length)] as string;
    if (hh(seed + i * 7) > 0.85) {
      R(g, cx, y - 3, bh, 3, c);
      cx += bh + 1;
    } else {
      R(g, cx, y - bh, bw, bh, c);
      R(g, cx, y - bh, 1, bh, mix(c, "#ffffff", 0.25));
      cx += bw;
    }
    i++;
  }
}

/** A screen with lines of code, scrolled by `scroll` rows. */
export function screen(g: G, x: number, y: number, w: number, h: number, scroll = 0, bg = "#14203d") {
  R(g, x, y, w, h, bg);
  const tones = ["#7fb0ff", "#c792ea", "#a5e075", "#ffcb6b", "#89ddff", "#5f6f94"];
  for (let r = 0; r < Math.floor((h - 2) / 2); r++) {
    const i = r + Math.floor(scroll);
    const indent = Math.floor(hh(i * 3.1) * 3) * 2;
    const len = Math.max(2, Math.floor(hh(i * 1.7) * (w - 6 - indent)));
    R(
      g,
      x + 2 + indent,
      y + 2 + r * 2,
      Math.min(len, w - 4 - indent),
      1,
      tones[Math.floor(hh(i * 5.3) * tones.length)] as string,
    );
  }
}

export function monitor(g: G, x: number, y: number, w: number, h: number, scroll = 0, bg?: string) {
  R(g, x + w / 2 - 2, y + h, 4, 4, "#2a2d35");
  R(g, x + w / 2 - 6, y + h + 3, 12, 2, "#2a2d35");
  R(g, x - 1, y - 1, w + 2, h + 2, "#1b1d23");
  screen(g, x, y, w, h, scroll, bg);
}

export function mug(g: G, x: number, y: number, c = "#f2efe9", light = -1) {
  R(g, x, y, 7, 8, c);
  R(g, light < 0 ? x + 5 : x, y + 1, 2, 7, mix(c, "#000000", 0.18));
  R(g, x + 7, y + 2, 2, 1, c);
  R(g, x + 8, y + 2, 1, 4, c);
  R(g, x + 7, y + 5, 2, 1, c);
  R(g, x + 1, y, 5, 1, "#5a3a26");
}

/** Steam over a cup: small puffs that rise, sway and fade. */
export function steam(g: G, x: number, y: number, t: number, n = 5, rise = 14) {
  const prev = g.globalAlpha;
  for (let i = 0; i < n; i++) {
    const p = (t * 0.45 + i / n) % 1;
    g.globalAlpha = prev * (1 - p) * 0.55;
    R(g, x + Math.sin(p * 7 + i * 2) * 1.6, y - p * rise, p > 0.5 ? 2 : 1, 1, "#ffffff");
  }
  g.globalAlpha = prev;
}

export function rain(g: G, x: number, y: number, w: number, h: number, t: number, c: string, n = 26) {
  const prev = g.globalAlpha;
  g.globalAlpha = prev * 0.55;
  for (let i = 0; i < n; i++) {
    const dx = Math.floor(hh(i) * w);
    const dy = (t * (40 + hh(i + 3) * 25) + hh(i + 7) * h) % (h + 4);
    R(g, x + dx, y + dy - 3, 1, 3, c);
  }
  // Beads on the glass that slide now and then.
  g.globalAlpha = prev * 0.8;
  for (let i = 0; i < 6; i++) {
    const p = (t * 0.08 + hh(i + 40)) % 1;
    R(g, x + Math.floor(hh(i + 20) * w), y + Math.floor(p * p * h), 1, 1, mix(c, "#ffffff", 0.4));
  }
  g.globalAlpha = prev;
}

export function snow(g: G, x: number, y: number, w: number, h: number, t: number, n = 22) {
  for (let i = 0; i < n; i++) {
    const dy = (t * (5 + hh(i) * 5) + hh(i + 2) * h) % h;
    const dx = (hh(i + 5) * w + Math.sin(t * 0.8 + i) * 2 + w) % w;
    R(g, x + dx, y + dy, 1, 1, "#eef4ff");
  }
}

/** A lamp's flicker, 0.8..1: slow breathing plus a rare dip. */
export const flicker = (t: number, seed = 0) => {
  const dip = hh(Math.floor(t * 9) + seed) > 0.93 ? 0.1 : 0;
  return 0.92 + 0.05 * Math.sin(t * 2.3 + seed) * Math.sin(t * 5.1) - dip;
};

/** A string of small bulbs hanging between two points; `t` twinkles them. */
export function bulbs(g: G, x0: number, y0: number, x1: number, y1: number, sag: number, t: number | null, step = 6) {
  const cols = ["#ffd27a", "#ffb35c", "#fff1b8", "#ffd27a"];
  const n = Math.max(2, Math.round((x1 - x0) / step));
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const x = x0 + (x1 - x0) * f;
    const y = y0 + (y1 - y0) * f + Math.sin(f * Math.PI) * sag;
    if (i < n) {
      const nx = x0 + ((x1 - x0) * (i + 1)) / n;
      for (let k = 0; k < nx - x; k++) {
        const ff = (i + k / (nx - x)) / n;
        R(g, x + k, y0 + (y1 - y0) * ff + Math.sin(ff * Math.PI) * sag, 1, 1, "#3a3550");
      }
    }
    const on = t === null ? 1 : 0.55 + 0.45 * Math.sin(t * (1.5 + hh(i) * 2) + i * 2.1);
    const c = cols[i % cols.length] as string;
    glow(g, x, y + 2, 4, c, 0.25 * on, 2);
    g.globalAlpha = 0.5 + 0.5 * on;
    R(g, x, y + 1, 1, 2, c);
    g.globalAlpha = 1;
  }
}

export function skyline(
  g: G,
  x: number,
  y: number,
  w: number,
  base: number,
  c: string,
  lit: string,
  seed: number,
  t: number | null,
) {
  let cx = x;
  let i = 0;
  while (cx < x + w) {
    const bw = 5 + Math.floor(hh(seed + i) * 8);
    const bh = 6 + Math.floor(hh(seed + i * 2.3) * (base - y));
    R(g, cx, base - bh, bw, bh, c);
    for (let wy = base - bh + 2; wy < base - 1; wy += 2)
      for (let wx = cx + 1; wx < cx + bw - 1; wx += 2) {
        const h1 = hh(wx * 3.1 + wy * 7.7 + seed);
        if (h1 > 0.62) {
          const on = t === null || h1 < 0.97 || Math.sin(t * 0.7 + h1 * 40) > -0.3;
          if (on) R(g, wx, wy, 1, 1, lit);
        }
      }
    cx += bw + (hh(seed + i * 5) > 0.7 ? 1 : 0);
    i++;
  }
}

export function desk(g: G, y: number, top: string, edge: string, grain = true) {
  R(g, -M, y, W + 2 * M, 4, top);
  R(g, -M, y, W + 2 * M, 1, mix(top, "#ffffff", 0.2));
  grad(g, -M, y + 4, W + 2 * M, H + M - y - 4, [edge, mix(edge, "#000000", 0.25), mix(edge, "#000000", 0.45)]);
  if (grain)
    for (let i = 0; i < 9; i++)
      R(
        g,
        -M + hh(i) * (W + 2 * M),
        y + 6 + Math.floor(hh(i + 3) * 10),
        6 + hh(i + 1) * 14,
        1,
        mix(edge, "#000000", 0.18),
      );
}

export interface Layers {
  far: G;
  mid: G;
  front: G;
}

/** How a room is drawn (its name, line, kind and roles are in `./catalog.ts`). */
export interface Scene {
  id: string;
  /** The key light on the agent: from the left (-1), right (1) or above (0), its colour and strength. */
  key: { side: -1 | 0 | 1; color: string; a: number };
  /** The light of the screen the camera sits on, on the agent's face. */
  screenGlow?: string;
  /** A night room: the agent's far side falls into shade. */
  night?: boolean;
  /** Where the agent's body ends (behind the desk), in grid rows. */
  seat?: number;
  far(g: G): void;
  mid(g: G): void;
  front(g: G): void;
  /** What moves, drawn over each layer every frame. `level`: the agent's voice. */
  live?(l: Layers, t: number, level: number): void;
}
