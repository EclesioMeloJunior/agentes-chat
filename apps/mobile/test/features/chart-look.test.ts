import { describe, expect, test } from "bun:test";
import type { ChartSpec } from "@agenteschat/client/lib/chart";
import {
  barRowValues,
  barThickness,
  COLUMN_VALUES_MAX,
  chartGap,
  chartLegend,
  chartPick,
  columnValue,
  columnValues,
  deltaParts,
  ringCenter,
} from "../../src/features/chat/chart-look";

const spec = (over: Partial<ChartSpec>): ChartSpec => ({
  type: "bar",
  title: "Clientes ativos",
  labels: ["S5", "S6"],
  series: [{ name: "Clientes", values: [180, 240] }],
  ...over,
});

describe("a message's chart", () => {
  test("a tap says the label apart from its values, in the subtitle's place", () => {
    expect(chartPick(spec({ unit: "clientes" }), 1, "pt-BR")).toEqual({ label: "S6", value: "240 clientes" });
    // Several series: each named before its value, as the web's tip says them.
    const two = spec({
      series: [
        { name: "Online", values: [3, 5] },
        { name: "Loja", values: [1, 2] },
      ],
    });
    expect(chartPick(two, 0, "pt-BR")).toEqual({ label: "S5", value: "Online 3 · Loja 1" });
    // A ring's slice: its own value.
    const ring = spec({ type: "pie", labels: ["A", "B"], unit: "R$", series: [{ name: "", values: [1200, 300] }] });
    expect(chartPick(ring, 0, "pt-BR")).toEqual({ label: "A", value: "R$ 1.200" });
  });

  test("only bars and lines of several series name them over the plot, which sits closer to the head", () => {
    const two = spec({
      series: [
        { name: "Online", values: [3, 5] },
        { name: "Loja", values: [1, 2] },
      ],
    });
    expect(chartLegend(two)).toBe(true);
    expect(chartLegend({ ...two, type: "line" })).toBe(true);
    expect(chartLegend(spec({}))).toBe(false);
    expect(chartLegend({ ...two, type: "pie" })).toBe(false);
    expect(chartGap(two)).toBe(8);
    expect(chartGap(spec({}))).toBe(16);
    expect(chartGap(spec({ type: "number", value: 42 }))).toBe(12);
  });

  test("a bar's line ends with its value, each series' when several, a stack's total", () => {
    expect(barRowValues(spec({ unit: "%" }), 1, "pt-BR")).toEqual(["240%"]);
    const two = spec({
      series: [
        { name: "Online", values: [3, 5] },
        { name: "Loja", values: [1, 2] },
      ],
    });
    expect(barRowValues(two, 1, "pt-BR")).toEqual(["5", "2"]);
    expect(barRowValues({ ...two, stacked: true }, 1, "pt-BR")).toEqual(["7"]);
  });

  test("one bar is thicker than each lane of several, both thicker in full screen", () => {
    expect(barThickness(1, false)).toBe(8);
    expect(barThickness(3, false)).toBe(6);
    expect(barThickness(1, true)).toBeGreaterThan(barThickness(1, false));
    expect(barThickness(2, true)).toBeGreaterThan(barThickness(2, false));
  });

  test("columns say their values over them only when few, of one series and not stacked", () => {
    const columns = spec({ vertical: true, labels: ["S1", "S2", "S3"], series: [{ name: "", values: [1, 2, 3] }] });
    expect(columnValues(columns)).toBe(true);
    const many = Array.from({ length: COLUMN_VALUES_MAX + 1 }, (_, i) => `S${i}`);
    expect(columnValues({ ...columns, labels: many })).toBe(false);
    expect(columnValues({ ...columns, vertical: false })).toBe(false);
    expect(columnValues({ ...columns, series: [...columns.series, { name: "B", values: [1, 1, 1] }] })).toBe(false);
    // Whole with its unit when it fits, else the short number alone.
    expect(columnValue(240, "%", "pt-BR", 44)).toBe("240%");
    // The language's own short form, a no-break space before its word.
    expect(columnValue(18420, "R$", "pt-BR", 44)).toBe("18,4\u00a0mil");
  });

  test("a ring's hole says its total short past a thousand, its unit or its series under it", () => {
    const ring = spec({ type: "pie", unit: "US$", series: [{ name: "Receita", values: [6200, 3498] }] });
    expect(ringCenter(ring, "pt-BR")).toEqual({ value: "9,7\u00a0mil", under: "US$" });
    expect(ringCenter({ ...ring, unit: undefined, series: [{ name: "Pedidos", values: [40, 60] }] }, "pt-BR")).toEqual({
      value: "100",
      under: "Pedidos",
    });
  });

  test("a big number's change says its way with an arrow, never guessing if it is good", () => {
    expect(deltaParts("+4,2% no mês")).toEqual({ text: "↑ 4,2% no mês", way: "up" });
    expect(deltaParts("−3 pp")).toEqual({ text: "↓ 3 pp", way: "down" });
    expect(deltaParts("-12")).toEqual({ text: "↓ 12", way: "down" });
    expect(deltaParts("igual à semana passada")).toEqual({ text: "igual à semana passada", way: null });
  });
});
