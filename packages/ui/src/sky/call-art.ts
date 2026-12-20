/**
 * The pictures a person may put behind them on camera in a call (packages/client/src/lib/call-backgrounds.ts): the
 * agents' pixel world as a still, DOM-free, so the web (a canvas) and later the phone paint the same thing. One sky
 * pixel is `CALL_ART_PIXEL` camera pixels; the field is dithered with the sky's Bayer 4×4 and the pixel agents are the
 * sky's own sprite. The person stands in the middle: the busy parts (sun, moon, agents) keep to the edges and the top.
 */
import { agentTones, bayerAt, drawSprite, EYE, mix, pixelOf, SKY_TONES, spriteTone, TEAM_NIGHT } from "./math";

export type CallArt = "sky" | "night" | "dusk" | "meadow" | "agents" | "agents-night";

/** Camera pixels per sky pixel at 1280×720 (a 320×180 sky). */
export const CALL_ART_PIXEL = 4;

/** The same picture every time: a small seeded generator. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Fills the sky: `field(u, v)` is a tone index (fractional) into `tones`, dithered between neighbours. */
function fill(
  buf: Uint32Array,
  w: number,
  h: number,
  tones: readonly string[],
  field: (u: number, v: number) => number,
) {
  const px = tones.map(pixelOf);
  const last = px.length - 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const f = field(x / w, y / h);
      const lo = Math.floor(f);
      const i = Math.max(0, Math.min(last, f - lo > bayerAt(x, y) ? lo + 1 : lo));
      buf[y * w + x] = px[i] ?? 0;
    }
}

/** Soft rounded clouds: each adds light to the field. [u, v, rx, ry, strength]. */
const CLOUDS: readonly (readonly [number, number, number, number, number])[] = [
  [0.14, 0.2, 0.17, 0.05, 2.2],
  [0.82, 0.14, 0.2, 0.055, 2.4],
  [0.6, 0.32, 0.12, 0.035, 1.6],
  [0.06, 0.55, 0.12, 0.04, 1.5],
  [0.93, 0.5, 0.11, 0.04, 1.4],
];
const clouds = (u: number, v: number) => {
  let f = 0;
  for (const [cx, cy, rx, ry, a] of CLOUDS) {
    const d = ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2;
    if (d < 1) f += a * (1 - d) ** 0.8;
  }
  return f;
};

/** Pixel agents along the edges, never in the middle third where the person is. */
function agents(buf: Uint32Array, w: number, h: number, rand: () => number, count: number, night: boolean) {
  const colors = ["sky", "indigo", "violet", "rose", "amber", "green", "teal"] as const;
  const eye = pixelOf(EYE);
  let placed = 0;
  for (let i = 0; i < count * 8 && placed < count; i++) {
    const k = rand() < 0.3 ? 2 : 1;
    const s = 9 * k;
    const x = Math.floor(rand() * (w - s));
    const y = Math.floor(rand() * (h - s));
    const mid = x + s > w * 0.3 && x < w * 0.7;
    if (mid && y + s > h * 0.18) continue;
    const color = colors[Math.floor(rand() * colors.length)] ?? "sky";
    const body = night ? mix(spriteTone(color), "#000000", 0.2) : spriteTone(color);
    drawSprite({ buf, w, h }, x, y, k, pixelOf(body), eye, rand() < 0.15);
    placed++;
  }
}

/** Stars: single sky pixels, a few as small crosses, in the upper part. */
function stars(buf: Uint32Array, w: number, h: number, rand: () => number, light: string, faint: string) {
  const a = pixelOf(light);
  const b = pixelOf(faint);
  for (let i = 0; i < Math.round((w * h) / 260); i++) {
    const x = Math.floor(rand() * w);
    const y = Math.floor(rand() * h * 0.7);
    buf[y * w + x] = rand() < 0.4 ? a : b;
  }
  for (let i = 0; i < 6; i++) {
    const x = 2 + Math.floor(rand() * (w - 4));
    const y = 2 + Math.floor(rand() * h * 0.45);
    if (x > w * 0.32 && x < w * 0.68) continue;
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const)
      buf[(y + dy) * w + x + dx] = a;
  }
}

/** A disc (sun or moon) of tone `color`, dithered at its rim. */
function disc(buf: Uint32Array, w: number, h: number, cx: number, cy: number, r: number, color: string, bite = 0) {
  const c = pixelOf(color);
  for (let y = Math.max(0, cy - r - 1); y < Math.min(h, cy + r + 2); y++)
    for (let x = Math.max(0, cx - r - 1); x < Math.min(w, cx + r + 2); x++) {
      const d = Math.hypot(x - cx, y - cy) / r;
      const cut = bite ? Math.hypot(x - cx - r * 0.45, y - cy + r * 0.2) / (r * 0.85) : 2;
      if (cut < 1) continue;
      if (d < 0.92 || (d < 1.08 && 1.08 - d > bayerAt(x, y) * 0.16)) buf[y * w + x] = c;
    }
}

/** Paints `art` into a `w`×`h` sky (RGBA pixels as `pixelOf` makes them, row by row). */
export function paintCallArt(art: CallArt, w: number, h: number): Uint32Array {
  const buf = new Uint32Array(w * h);
  const rand = seeded(art.length * 7919 + 17);
  const top = SKY_TONES.length - 1;
  switch (art) {
    case "sky":
    case "agents": {
      // Deep at the top, near white at the bottom, with clouds of the lightest tones.
      fill(buf, w, h, SKY_TONES, (u, v) => Math.min(top, 1 + v * 5.2 + clouds(u, v) * (art === "agents" ? 0.6 : 1)));
      if (art === "agents") agents(buf, w, h, rand, 26, false);
      else agents(buf, w, h, rand, 3, false);
      break;
    }
    case "night":
    case "agents-night": {
      const tones = [...TEAM_NIGHT];
      fill(buf, w, h, tones, (u, v) => 0.2 + v * 4.6 + 1.6 * smooth((v - 0.8) / 0.2) + Math.abs(u - 0.5) * 0.4);
      stars(buf, w, h, rand, "#eef7ff", "#6f8fd8");
      if (art === "night")
        disc(buf, w, h, Math.round(w * 0.84), Math.round(h * 0.2), Math.round(h * 0.09), "#eef7ff", 1);
      else agents(buf, w, h, rand, 22, true);
      break;
    }
    case "dusk": {
      // Violet up high to rose and amber at the horizon, the sun half set behind it.
      const tones = [
        ...agentTones("violet").slice(0, 3),
        ...agentTones("rose").slice(2, 5),
        ...agentTones("amber").slice(4, 7),
      ];
      const last = tones.length - 1;
      fill(buf, w, h, tones, (u, v) => Math.min(last, v * last * 1.05 + clouds(u, v) * 0.5));
      disc(
        buf,
        w,
        h,
        Math.round(w * 0.18),
        Math.round(h * 0.86),
        Math.round(h * 0.12),
        agentTones("amber")[7] ?? "#fff3d6",
      );
      const ground = pixelOf(mix(agentTones("violet")[0] ?? "#1a1040", "#000000", 0.35));
      for (let y = Math.round(h * 0.9); y < h; y++) for (let x = 0; x < w; x++) buf[y * w + x] = ground;
      break;
    }
    case "meadow": {
      // A day sky over rolling green hills.
      fill(buf, w, h, SKY_TONES, (u, v) => Math.min(top, 2 + v * 6 + clouds(u, v)));
      const greens = agentTones("green");
      const hill = (u: number, k: number, a: number) => 0.72 + k * Math.sin(u * Math.PI * a + k * 9) * 0.06;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const far = Math.round(hill(u, 0.8, 2.2) * h);
        const near = Math.round((hill(u, 1.2, 1.4) + 0.08) * h);
        for (let y = far; y < h; y++) {
          const depth = y >= near ? 2 + ((y - near) / (h - near)) * 1.5 : 0.8 + ((y - far) / h) * 2;
          const i = Math.floor(depth) + (depth % 1 > bayerAt(x, y) ? 1 : 0);
          buf[y * w + x] = pixelOf(greens[Math.max(0, Math.min(greens.length - 1, 5 - i))] ?? "#2f8f4f");
        }
      }
      agents(buf, w, h, rand, 3, false);
      break;
    }
  }
  return buf;
}
