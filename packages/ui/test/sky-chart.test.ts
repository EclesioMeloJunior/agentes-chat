import { describe, expect, test } from "bun:test";
import {
  type AxisTick,
  areaCells,
  areaClip,
  axisOffsets,
  barCells,
  cellPaths,
  chartRamp,
  chartSlices,
  curvePieces,
  linePoints,
  lineTops,
  nearestPoint,
  ringCells,
  seriesLinePoints,
  seriesTone,
  smoothPath,
} from "../src/sky/chart";

describe("chart cells (C · Traço + trama)", () => {
  test("a bar is light at its start and deeper at its tip; the lead bar runs deeper", () => {
    const lead = barCells(40, 6, true);
    const other = barCells(40, 6, false);
    const avg = (cells: Uint8Array, from: number, to: number) => {
      let sum = 0;
      for (let y = 0; y < 6; y++) for (let x = from; x < to; x++) sum += cells[y * 40 + x] ?? 0;
      return sum / (6 * (to - from));
    };
    expect(avg(lead, 0, 8)).toBeLessThan(avg(lead, 32, 40));
    expect(avg(other, 32, 40)).toBeLessThan(avg(lead, 32, 40));
    expect(Math.max(...lead)).toBeLessThan(chartRamp("amber").length);
  });

  test("the area starts in the line's own cell, solid a few cells deep, then thins out going down", () => {
    const cells = areaCells(10, 20, Array(10).fill(2.6));
    for (let x = 0; x < 10; x++) {
      expect(cells[1 * 10 + x]).toBe(0);
      // No gap under the stroke: the line's own cell and the one under it in the near tone.
      for (const y of [2, 3]) expect(cells[y * 10 + x]).toBe(1);
    }
    const row = (y: number) => Array.from({ length: 10 }, (_, x) => cells[y * 10 + x]).filter((v) => v !== 0).length;
    expect(row(5)).toBeGreaterThan(row(17));
    // Nothing left by the bottom edge: it never stops on a line.
    expect(row(19)).toBe(0);
  });

  test("the area thins out over the box's last rows even under a line that runs low", () => {
    const rows = 40;
    const cells = areaCells(32, rows, Array(32).fill(30.2));
    const row = (y: number) => Array.from({ length: 32 }, (_, x) => cells[y * 32 + x]).filter((v) => v !== 0).length;
    expect(row(30)).toBe(32);
    expect(row(rows - 1)).toBe(0);
    expect(row(34)).toBeGreaterThan(row(38));
  });

  test("the near tone gives way to the far one by the dither, not at one row", () => {
    const cols = 64;
    const cells = areaCells(cols, 60, Array(cols).fill(0.5));
    const both = (y: number) => {
      const r = Array.from({ length: cols }, (_, x) => cells[y * cols + x]);
      return r.includes(1) && r.includes(2);
    };
    expect([10, 20, 30].some(both)).toBe(true);
  });

  test("the area's clip runs along the curve, level out to the box's sides, then round its bottom", () => {
    const pts = linePoints([1, 3, 2], 100, 50);
    const clip = areaClip(pts, 100, 50);
    expect(clip.startsWith(`M0,${pts[0]?.[1]} L8,`)).toBe(true);
    expect(clip).toContain(smoothPath(pts).slice(1));
    expect(clip.endsWith(`L100,${pts[2]?.[1]} L100,50 L0,50 Z`)).toBe(true);
    expect(areaClip([], 100, 50)).toBe("");
  });

  test("a ring is empty in the middle and swept clockwise from the top", () => {
    const full = ringCells(40, [0.5, 0.5]);
    expect(full[20 * 40 + 20]).toBe(-1);
    expect(full[2 * 40 + 24]).not.toBe(-1);
    const half = ringCells(40, [0.5, 0.5], 0.25);
    expect(half[20 * 40 + 1]).toBe(-1); // the left side comes last
  });

  test("points span the box; the path starts at the first one", () => {
    const pts = linePoints([1, 3, 2], 100, 50);
    expect(pts[0]?.[0]).toBe(8);
    expect(pts[2]?.[0]).toBe(92);
    expect(pts[1]?.[1]).toBeLessThan(pts[0]?.[1] ?? 0);
    expect(smoothPath(pts).startsWith("M8,")).toBe(true);
  });

  test("the line's tops follow the curve between its points", () => {
    const pts = linePoints([1, 3, 2], 100, 50);
    const tops = lineTops(pts, 50, 2);
    expect(tops[4]).toBeCloseTo((pts[0]?.[1] ?? 0) / 2, 0);
    expect(tops[25]).toBeCloseTo((pts[1]?.[1] ?? 0) / 2, 0);
    expect(Number.isNaN(tops[0] as number)).toBe(true);
  });

  test("the curve never runs back nor past its points, however unevenly they are spaced", () => {
    // A total that only grows, as a plan's window does: a long quiet stretch, then an hour by hour climb to its limit
    // (y 20), then flat. A Catmull-Rom curve looped back at the first close points and rose over the limit after them.
    const pts: [number, number][] = [
      [0, 200],
      [300, 198],
      [306, 170],
      [312, 120],
      [318, 20],
      [700, 20],
    ];
    let from = pts[0] as readonly [number, number];
    for (const { c1, c2, to } of curvePieces(pts)) {
      for (const c of [c1, c2]) {
        if (!c) continue;
        expect(c[0]).toBeGreaterThanOrEqual(from[0]);
        expect(c[0]).toBeLessThanOrEqual(to[0]);
        expect(c[1]).toBeGreaterThanOrEqual(Math.min(from[1], to[1]));
        expect(c[1]).toBeLessThanOrEqual(Math.max(from[1], to[1]));
      }
      from = to;
    }
    const tops = lineTops(pts, 701);
    // Every column under the line has its top: no gap in the area, and nothing over the limit.
    expect(tops.filter((v) => Number.isNaN(v))).toHaveLength(0);
    expect(Math.min(...tops)).toBeGreaterThanOrEqual(20 - 1e-9);
    expect(tops[500]).toBeCloseTo(20, 9);
  });

  test("points with no width between them join straight", () => {
    const d = smoothPath([
      [0, 50],
      [10, 40],
      [10, 10],
      [20, 5],
    ]);
    expect(d).toBe("M0,50 L10,40 L10,10 L20,5");
    expect(lineTops([[4, 30]], 10)[4]).toBe(30);
  });

  test("cells become one rectangle per run", () => {
    const paths = cellPaths([1, 1, 0, 2, -1, -1], 3, 2, 2, true);
    expect(paths.get(1)).toBe("M0 0h4v2h-4Z");
    expect(paths.get(2)).toBe("M0 2h2v2h-2Z");
    expect(paths.has(0)).toBe(false);
  });
});

describe("the dates under a chat line chart", () => {
  test("two weeks keep both ends and fit the dates between them at the reader's text size", () => {
    const values = [12, 8, 11, 9, 5, 8, 7, 10, 12, 13, 7, 14, 19, 16];
    const shown = (width: number, labelWidth: number) => {
      const ticks: AxisTick[] = linePoints(values, width, 150).map(([x], i) => ({ x, label: `${10 + i}/12` }));
      const sizes = Object.fromEntries(ticks.map(({ label }) => [label, labelWidth]));
      const offsets = axisOffsets(ticks, sizes, width);
      let right = 0;
      for (const [i, tick] of ticks.entries()) {
        const left = offsets.get(tick);
        if (i === 0) expect(left).toBe(0);
        else if (i === ticks.length - 1) expect(left).toBe(width - labelWidth);
        else if (left !== undefined) expect(left + labelWidth / 2).toBeCloseTo(tick.x);
        if (left === undefined) continue;
        if (i > 0) expect(left - right).toBeGreaterThanOrEqual(8);
        right = left + labelWidth;
      }
      return offsets.size;
    };
    const narrow = shown(276, 36);
    expect(narrow).toBeGreaterThan(2);
    expect(narrow).toBeLessThan(values.length);
    expect(shown(276, 68)).toBeLessThan(narrow);
    expect(shown(768, 36)).toBe(values.length);
  });

  test("repeated labels share a measurement but keep their own positions", () => {
    const first = { x: 20, label: "Mon" };
    const next = { x: 56, label: "Mon" };
    const offsets = axisOffsets([first, next], { Mon: 28 }, 100);
    expect(offsets.get(first)).toBe(6);
    expect(offsets.get(next)).toBe(42);
    expect(axisOffsets([first, { ...next, x: 55 }], { Mon: 28 }, 100).size).toBe(1);
  });

  test("a label waits for a measurement and enough room for the whole word", () => {
    const ticks = [{ x: 50, label: "September" }];
    expect(axisOffsets(ticks, {}, 100).size).toBe(0);
    expect(axisOffsets(ticks, { September: 0 }, 100).size).toBe(0);
    expect(axisOffsets(ticks, { September: 101 }, 100).size).toBe(0);
    expect(axisOffsets(ticks, { September: 100 }, 100).size).toBe(1);
  });
});

describe("the point under a pointer", () => {
  test("the nearest across, whatever its height; none with no points", () => {
    const points: [number, number][] = [
      [0, 40],
      [50, 2],
      [100, 30],
    ];
    expect(nearestPoint(points, -20)).toBe(0);
    expect(nearestPoint(points, 24)).toBe(0);
    expect(nearestPoint(points, 26)).toBe(1);
    expect(nearestPoint(points, 400)).toBe(2);
    expect(nearestPoint([], 10)).toBe(-1);
  });
});

describe("charts of several series", () => {
  test("each series gets its own tone, up to every slice there is", () => {
    const slices = chartSlices("sky");
    const tones = (n: number) => Array.from({ length: n }, (_, k) => seriesTone(slices, k, n));
    // Three fit with a slice between each, so neighbours read apart.
    expect(tones(3)).toEqual([0, 2, 4].map((i) => slices[i] as string));
    for (const n of [4, 5, 6]) expect(new Set(tones(n)).size).toBe(n);
  });

  test("lines share one scale: the same value sits at the same height in every series", () => {
    const [a, b] = seriesLinePoints(
      [
        [1, 5],
        [5, 1, 3],
      ],
      100,
      50,
    );
    expect(a?.[1]?.[1]).toBe(b?.[0]?.[1] as number);
    expect(a?.[0]?.[1]).toBe(b?.[1]?.[1] as number);
    // Each series spans the width on its own.
    expect(a?.map(([x]) => x)).toEqual([8, 92]);
    expect(b?.map(([x]) => x)).toEqual([8, 50, 92]);
    expect(seriesLinePoints([[1, 2]], 100, 50, 0)[0]?.map(([x]) => x)).toEqual([0, 100]);
  });
});
