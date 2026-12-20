import { type ChartSpec, formatChartValue } from "@agenteschat/client/lib/chart";
import { shortNumber } from "../dashboards/logic";

/**
 * What a tapped label says in a message's chart, in its subtitle's place: the label (drawn in semibold) and its
 * values ("S6" and "240 clientes"; each series named when there are several, as the web's tip says them).
 */
export function chartPick(spec: ChartSpec, i: number, locale: string): { label: string; value: string } {
  const label = spec.labels[i] ?? "";
  if (spec.type === "pie") return { label, value: formatChartValue(spec.series[0]?.values[i] ?? 0, spec.unit, locale) };
  const one = spec.series.length === 1;
  const value = spec.series
    .map((s) => {
      const v = formatChartValue(s.values[i] ?? 0, spec.unit, locale);
      return one || !s.name ? v : `${s.name} ${v}`;
    })
    .join(" · ");
  return { label, value };
}

/** Whether a chart names its series in a legend over it: bars or lines of more than one. */
export const chartLegend = (spec: ChartSpec) => (spec.type === "bar" || spec.type === "line") && spec.series.length > 1;

/**
 * The room between a message's chart and its head: its legend close under the head (the plot keeps its own room under
 * the legend), a big number a step closer, any other plot a step apart.
 */
export function chartGap(spec: ChartSpec): number {
  if (chartLegend(spec)) return 8;
  return spec.type === "number" ? 12 : 16;
}

/**
 * What a bar's line says at its end: a stack's total; else each series' value in order (the first drawn in semibold,
 * the others quieter after a dot).
 */
export function barRowValues(spec: ChartSpec, i: number, locale: string): string[] {
  if (spec.stacked && spec.series.length > 1) {
    const total = spec.series.reduce((a, s) => a + (s.values[i] ?? 0), 0);
    return [formatChartValue(total, spec.unit, locale)];
  }
  return spec.series.map((s) => formatChartValue(s.values[i] ?? 0, spec.unit, locale));
}

/**
 * How thick a bar under its line is: one bar (a single series, or a stack) a little thicker than each lane of several
 * side by side, both a step thicker in full screen.
 */
export const barThickness = (lanes: number, big: boolean) => (lanes > 1 ? (big ? 8 : 6) : big ? 10 : 8);

/** Columns up to this many say their value over each one; past it they crowd, and a tap says it. */
export const COLUMN_VALUES_MAX = 6;

/** Whether a chart's columns say their values over them: one series going up, not stacked (a stack says its total). */
export const columnValues = (spec: ChartSpec) =>
  spec.type === "bar" &&
  spec.vertical === true &&
  !spec.stacked &&
  spec.series.length === 1 &&
  spec.labels.length <= COLUMN_VALUES_MAX;

/**
 * The value over a column `slot` points wide: whole with its unit when it fits (about 7 points a character at the
 * caption's size), else the short number alone ("18,4 mil"), as a widget's columns say theirs.
 */
export function columnValue(value: number, unit: string | undefined, locale: string, slot: number): string {
  const full = formatChartValue(value, unit, locale);
  return full.length * 7 <= slot ? full : shortNumber(value, locale);
}

/**
 * What a ring says in its hole: its total, short past a thousand ("9,7 mil"), and under it the unit, or the series'
 * name when it has none.
 */
export function ringCenter(spec: ChartSpec, locale: string): { value: string; under: string | null } {
  const total = (spec.series[0]?.values ?? []).reduce((a, b) => a + b, 0);
  const value = Math.abs(total) >= 1000 ? shortNumber(total, locale) : formatChartValue(total, undefined, locale);
  return { value, under: spec.unit || spec.series[0]?.name || null };
}

/**
 * A big number's change, by the sign it opens with: up or down with its arrow ("↑ 4,2% no mês"), or as written when it
 * has none. Only the direction: whether it is good news is the words' to say.
 */
export function deltaParts(delta: string): { text: string; way: "up" | "down" | null } {
  const text = delta.trim();
  const sign = text[0];
  const rest = text.slice(1).trim();
  if (sign === "+" || sign === "↑") return { text: `↑ ${rest}`, way: "up" };
  if (sign === "-" || sign === "−" || sign === "↓") return { text: `↓ ${rest}`, way: "down" };
  return { text, way: null };
}
