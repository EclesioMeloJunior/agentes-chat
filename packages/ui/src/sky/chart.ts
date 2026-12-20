/**
 * Charts in messages, C · Traço + trama: clean shapes (rounded bars, a smooth line,
 * a round ring) filled with a fine dither in the agent's tones. DOM-free: these return which tone each cell
 * takes; the web paints them on a canvas, the phone app on Skia. Cells are 1 point: a fine grain, light on the card
 * (ADR 0135 §22).
 */
import { type AgentColorName, gradientOf, type SkyPair } from "../agent/engine.js";
import { bayerAt, mix } from "./math";

/** Points per dither cell. */
export const CHART_CELL = 1;

/** The fill ramp, light to deep (6 tones). */
export function chartRamp(color: AgentColorName | SkyPair = "sky"): string[] {
  const [top, bottom] = gradientOf(color);
  return [
    mix(top, "#ffffff", 0.55),
    mix(top, "#ffffff", 0.25),
    top,
    mix(top, bottom, 0.5),
    bottom,
    mix(bottom, "#000000", 0.35),
  ];
}

/** The line's stroke and its points. */
export function chartInk(color: AgentColorName | SkyPair = "sky", dark = false): string {
  const [top, bottom] = gradientOf(color);
  return dark ? top : bottom;
}

/** About a dark card's color: the dark area tones are the agent's deep tone taken part of the way into it. */
const DARK_CARD = "#202020";

/**
 * The two tones of the area under a line (near the line, then farther down), a step toward the card: the light one
 * from the agent's light tone toward white, the dark one from its deep tone toward the dark card. Bars, a goal's fill
 * and a ranking's bars take the near one (`widgetTones`).
 */
export function chartAreaTones(color: AgentColorName | SkyPair = "sky", dark = false): [string, string] {
  const [top, bottom] = gradientOf(color);
  return dark
    ? [mix(bottom, DARK_CARD, 0.32), mix(bottom, DARK_CARD, 0.58)]
    : [mix(top, "#ffffff", 0.42), mix(top, "#ffffff", 0.68)];
}

/** A pie's slices, strongest first (and the legend's swatches). */
export function chartSlices(color: AgentColorName | SkyPair = "sky", dark = false): string[] {
  const [top, bottom] = gradientOf(color);
  return dark
    ? [
        top,
        mix(top, bottom, 0.5),
        bottom,
        mix(bottom, "#000000", 0.25),
        mix(bottom, "#000000", 0.45),
        mix(bottom, "#000000", 0.6),
      ]
    : [
        bottom,
        mix(bottom, top, 0.5),
        top,
        mix(top, "#ffffff", 0.35),
        mix(top, "#ffffff", 0.55),
        mix(top, "#ffffff", 0.72),
      ];
}

/**
 * A bar's cells (`cols` × `rows`), as ramp indexes: light at its start, deeper toward its tip; the top
 * value (`lead`) runs deeper than the rest.
 */
export function barCells(cols: number, rows: number, lead: boolean): Uint8Array {
  const out = new Uint8Array(cols * rows);
  const n = 5;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const f = 0.12 + (x / Math.max(1, cols - 1)) * (lead ? 0.8 : 0.5);
      const k = f * n;
      const lo = Math.floor(k);
      out[y * cols + x] = Math.min(n, lo + (k - lo > bayerAt(x, y) ? 1 : 0));
    }
  return out;
}

/** How many cells under the line the area stays solid in the near tone before it starts thinning out. */
const AREA_SOLID = 2;
/** The area's density right under its solid band, and how far past it the far tone reaches. */
const AREA_DENSITY = 0.6;
const AREA_HALO = 1.6;
/** The share of the box, at its bottom, over which the area thins out to none whatever the line's height. */
const AREA_FADE = 0.4;

/**
 * The area under a line: `tops[x]` is the line's height at each column, in cells (NaN where there is none).
 * 0 = empty, 1 = the near tone, 2 = the far tone. It starts in the line's own cell, solid for a few cells, then thins
 * out going down: by its own column's fall and over the box's last rows, so it has no cells left by the bottom edge
 * and never stops on a line. The near tone where it is dense, the far one around it, by one Bayer threshold, so no
 * row shows where one gives way to the other. Drawn clipped by the curve (`areaClip`), it meets the stroke with no
 * gap and no steps.
 */
export function areaCells(cols: number, rows: number, tops: readonly number[]): Uint8Array {
  const out = new Uint8Array(cols * rows);
  for (let x = 0; x < cols; x++) {
    const top = tops[x];
    if (top === undefined || Number.isNaN(top)) continue;
    const y0 = Math.floor(top);
    for (let y = Math.max(0, y0); y < rows; y++) {
      const d = y - y0;
      if (d < AREA_SOLID) {
        out[y * cols + x] = 1;
        continue;
      }
      const fall = 1 - (d - AREA_SOLID) / Math.max(1, rows - y0 - AREA_SOLID);
      const bottom = Math.min(1, Math.max(0, (rows - 1 - y) / (rows * AREA_FADE)));
      const k = AREA_DENSITY * fall * bottom;
      const b = bayerAt(x, y);
      if (k > b) out[y * cols + x] = 1;
      else if (k * AREA_HALO > b) out[y * cols + x] = 2;
    }
  }
  return out;
}

/**
 * What clips a line's area, as SVG path data in the box's points (a CSS `clip-path: path()` on the web, a Skia clip on
 * the phone): along the curve `smoothPath` draws, level out to the box's sides, then round its bottom. The area's
 * cells start in the line's own cell (`areaCells`); this cuts them on the curve itself.
 */
export function areaClip(points: readonly (readonly [number, number])[], width: number, height: number): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return "";
  return `M0,${first[1]} L${smoothPath(points).slice(1)} L${width},${last[1]} L${width},${height} L0,${height} Z`;
}

/**
 * A ring of `size` × `size` cells split by `shares` (0..1, in order, clockwise from the top), swept up to
 * `sweep`. Each cell is the slice index to paint (the outer band dithers into the next slice), or -1.
 */
export function ringCells(size: number, shares: readonly number[], sweep = 1): Int8Array {
  const out = new Int8Array(size * size).fill(-1);
  const ends: number[] = [];
  let acc = 0;
  for (const s of shares) {
    acc += s;
    ends.push(acc);
  }
  const c = size / 2;
  const outer = size / 2;
  const inner = outer * 0.57;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - c;
      const dy = y + 0.5 - c;
      const d = Math.hypot(dx, dy);
      if (d > outer || d < inner) continue;
      const a = ((Math.atan2(dy, dx) + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI);
      if (a > sweep) continue;
      let i = ends.findIndex((e) => a < e);
      if (i < 0) i = ends.length - 1;
      const t = (d - inner) / (outer - inner);
      out[y * size + x] = t > 0.62 && t - 0.62 > bayerAt(x, y) * 0.5 ? (i + 1) % shares.length : i;
    }
  return out;
}

type Pt = readonly [number, number];

/** One piece of a smooth line, from where the one before it ended: straight, or a cubic Bézier through `c1` and `c2`. */
export interface CurvePiece {
  to: Pt;
  c1?: Pt;
  c2?: Pt;
}

const signOf = (v: number) => (v < 0 ? -1 : 1);

/**
 * The line through `points` as pieces: a monotone cubic in x (Steffen 1990, as d3's `curveMonotoneX`). Between two
 * points it never goes past either one's value, so a peak stays the highest point, a flat stretch stays flat and a
 * total that only grows never dips or rises over its limit; and it never runs back in x, whatever the spacing (a
 * Catmull-Rom curve loops where a long gap meets points close together). Each piece's control points sit a third of
 * its width in from either end, so x moves evenly along it. Points with no width between them (the same x, or one
 * behind the other) join with a straight piece.
 */
export function curvePieces(points: readonly Pt[]): CurvePiece[] {
  const pieces: CurvePiece[] = [];
  let run: Pt[] = [];
  const close = () => {
    const n = run.length;
    if (n === 2 && run[1]) pieces.push({ to: run[1] });
    if (n < 3) return;
    // Each stretch's slope, then a slope at each point no steeper than its neighbours allow (0 at a peak or a dip).
    const h = run.slice(1).map((p, i) => p[0] - (run[i]?.[0] ?? 0));
    const d = run.slice(1).map((p, i) => (p[1] - (run[i]?.[1] ?? 0)) / (h[i] ?? 1));
    const m = new Array<number>(n).fill(0);
    for (let i = 1; i < n - 1; i++) {
      const [h0 = 1, h1 = 1, d0 = 0, d1 = 0] = [h[i - 1], h[i], d[i - 1], d[i]];
      const p = (d0 * h1 + d1 * h0) / (h0 + h1);
      m[i] = (signOf(d0) + signOf(d1)) * Math.min(Math.abs(d0), Math.abs(d1), 0.5 * Math.abs(p)) || 0;
    }
    // The ends lean on their one neighbour.
    m[0] = (3 * (d[0] ?? 0) - (m[1] ?? 0)) / 2;
    m[n - 1] = (3 * (d[n - 2] ?? 0) - (m[n - 2] ?? 0)) / 2;
    for (let i = 0; i < n - 1; i++) {
      const a = run[i];
      const b = run[i + 1];
      if (!a || !b) continue;
      const third = (b[0] - a[0]) / 3;
      pieces.push({
        c1: [a[0] + third, a[1] + third * (m[i] ?? 0)],
        c2: [b[0] - third, b[1] - third * (m[i + 1] ?? 0)],
        to: b,
      });
    }
  };
  for (const p of points) {
    const last = run[run.length - 1];
    if (last && p[0] <= last[0]) {
      close();
      pieces.push({ to: p });
      run = [];
    }
    run.push(p);
  }
  close();
  return pieces;
}

/** A smooth path through points (`curvePieces`), as SVG `d` (the web's SVG and Skia read it). */
export function smoothPath(points: readonly (readonly [number, number])[]): string {
  const first = points[0];
  if (!first) return "";
  let d = `M${first[0]},${first[1]}`;
  for (const { c1, c2, to } of curvePieces(points))
    d += c1 && c2 ? ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${to[0]},${to[1]}` : ` L${to[0]},${to[1]}`;
  return d;
}

/** Where each point sits in a `width` × `height` box (padding `pad`), with a little room above and below. */
export function linePoints(values: readonly number[], width: number, height: number, pad = 8): [number, number][] {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || Math.abs(hi) || 1;
  const bottom = lo - span * 0.15;
  const top = hi + span * 0.08;
  return values.map((v, i) => [
    pad + (i * (width - 2 * pad)) / Math.max(1, values.length - 1),
    pad + (1 - (v - bottom) / (top - bottom)) * (height - 2 * pad),
  ]);
}

/**
 * Several lines' points on one shared scale, so they compare against the same axis: `linePoints` over every value,
 * then split back per series, each series spread across the width (`inset` from each side, 0 for edge to edge).
 */
export function seriesLinePoints(
  series: readonly (readonly number[])[],
  width: number,
  height: number,
  inset = 8,
): [number, number][][] {
  const flat = linePoints(series.flat(), width, height);
  let at = 0;
  return series.map((values) =>
    values.map((_, i): [number, number] => [
      inset + (i * (width - 2 * inset)) / Math.max(1, values.length - 1),
      flat[at++]?.[1] ?? 0,
    ]),
  );
}

export type AxisTick = { x: number; label: string; today?: boolean };

/** Center labels on their points and keep them inside the plot. Reserve today's tick and the ends of
 * the range first, then fit as many intermediate labels as the measured text allows. */
export function axisOffsets(ticks: readonly AxisTick[], sizes: Record<string, number>, width: number, gap = 8) {
  const taken: { left: number; right: number }[] = [];
  const offsets = new Map<AxisTick, number>();
  const priority = (tick: AxisTick) => (tick.today ? 2 : tick === ticks[0] || tick === ticks.at(-1) ? 1 : 0);
  for (const tick of [...ticks].sort((a, b) => priority(b) - priority(a))) {
    const w = sizes[tick.label];
    if (typeof w !== "number" || !(w > 0 && w <= width)) continue;
    const left = Math.max(0, Math.min(tick.x - w / 2, width - w));
    const right = left + w;
    if (taken.some((box) => box.right + gap > left && box.left < right + gap)) continue;
    taken.push({ left, right });
    offsets.set(tick, left);
  }
  return offsets;
}

/**
 * Series `k`'s tone among `n` (from `chartSlices`): every other slice while they fit, so neighbours read apart, then
 * every slice, so no two series share one. Series 0 gets the first slice, the line's own ink.
 */
export function seriesTone(slices: readonly string[], k: number, n: number): string {
  const step = n * 2 <= slices.length ? 2 : 1;
  return slices[(k * step) % slices.length] ?? slices[0] ?? "";
}

/**
 * A tone for each series by its colour, for a chart that tells agents apart (they often share the default sky): the
 * first of a colour takes its own ink, the next ones of that colour its further slices (`seriesTone`), so two of one
 * colour side by side still part, and a colour alone keeps its tone.
 */
export function colorTones(colors: readonly AgentColorName[], dark = false): string[] {
  const groups = new Map<AgentColorName, { count: number; next: number; shades: string[] }>();
  const series = colors.map((color) => {
    const group = groups.get(color) ?? { count: 0, next: 0, shades: chartSlices(color, dark) };
    group.count++;
    groups.set(color, group);
    return group;
  });
  return series.map((group) => seriesTone(group.shades, group.next++, group.count));
}

/** The index of the point nearest `x` across (the one a pointer or a tap is on); -1 with no points. */
export function nearestPoint(points: readonly (readonly [number, number])[], x: number): number {
  let best = -1;
  points.forEach(([px], i) => {
    if (best < 0 || Math.abs(px - x) < Math.abs((points[best]?.[0] ?? 0) - x)) best = i;
  });
  return best;
}

/**
 * The line's height at each column (in cells), from the same curve `smoothPath` draws (its pieces sampled, at least
 * three times a column, so none is skipped), NaN where the line doesn't reach: the area's tops, without measuring a
 * DOM path. A column takes the line's highest point in it, so where the line climbs steeply the area reaches it.
 */
export function lineTops(points: readonly (readonly [number, number])[], cols: number, cell = CHART_CELL): number[] {
  const tops = new Array<number>(cols).fill(Number.NaN);
  const put = (x: number, y: number) => {
    const col = Math.round(x / cell);
    if (col < 0 || col >= cols) return;
    const top = tops[col] as number;
    if (Number.isNaN(top) || y / cell < top) tops[col] = y / cell;
  };
  let from = points[0];
  if (!from) return tops;
  put(from[0], from[1]);
  for (const { c1, c2, to } of curvePieces(points)) {
    const a = from;
    const steps = Math.max(8, Math.ceil(Math.abs(to[0] - a[0]) / cell) * 3);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      if (!c1 || !c2) {
        put(a[0] + (to[0] - a[0]) * t, a[1] + (to[1] - a[1]) * t);
        continue;
      }
      const u = 1 - t;
      const x = u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * to[0];
      const y = u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * to[1];
      put(x, y);
    }
    from = to;
  }
  return tops;
}

/**
 * Cells as SVG path data, one string per value (runs along a row merged into one rectangle): what Skia
 * draws on the phone (`Skia.Path.MakeFromSVGString`). Values below 0, and 0 when `skipZero`, are empty.
 */
export function cellPaths(
  cells: ArrayLike<number>,
  cols: number,
  rows: number,
  cell = CHART_CELL,
  skipZero = false,
): Map<number, string> {
  const out = new Map<number, string>();
  const add = (v: number, x0: number, x1: number, y: number) => {
    const d = `M${x0 * cell} ${y * cell}h${(x1 - x0) * cell}v${cell}h${-(x1 - x0) * cell}Z`;
    out.set(v, (out.get(v) ?? "") + d);
  };
  for (let y = 0; y < rows; y++) {
    let start = 0;
    let run = cells[y * cols] ?? -1;
    for (let x = 1; x <= cols; x++) {
      const v = x < cols ? (cells[y * cols + x] ?? -1) : Number.NaN;
      if (v === run) continue;
      if (run >= 0 && !(skipZero && run === 0)) add(run, start, x, y);
      start = x;
      run = v;
    }
  }
  return out;
}
