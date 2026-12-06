import {
  barPointText,
  barSegments,
  type ChartSpec,
  chartShares,
  chartTable,
  formatChartValue,
} from "@agenteschat/client/lib/chart";
import type { AgentColorName } from "@agenteschat/ui/agent/engine";
import {
  areaCells,
  areaClip,
  barCells,
  CHART_CELL,
  chartAreaTones,
  chartInk,
  chartRamp,
  chartSlices,
  lineTops,
  ringCells,
  seriesLinePoints,
  seriesTone,
  smoothPath,
} from "@agenteschat/ui/sky/chart";
import { Canvas, Circle, DashPathEffect, Group, Path, Skia } from "@shopify/react-native-skia";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type LayoutChangeEvent, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from "react-native";
import Animated, { FadeIn, useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  EmptyState,
  Icon,
  motion,
  PressScale,
  SheetBar,
  Text,
  useReducedMotion,
  useRouteSheetScrollable,
  useTheme,
} from "@/ui";
import { router } from "@/ui/navigation";
import { CellImage } from "../dashboards/cell-image";
import { useColors } from "../shared/hooks";
import { keepOpen, keptOpen } from "./kept-sizes";
import type { Inline } from "./logic";
import { Table } from "./MessageSpans";

/** Charts already drawn once (by their data): a row the list mounts again doesn't grow its chart in twice. */
const drawn = new Set<string>();
const keyOf = (spec: ChartSpec) => JSON.stringify([spec.type, spec.title, spec.labels, spec.series, spec.value]);

/** The chart open in full screen (a route can't carry the data in its URL). */
let opened: { spec: ChartSpec; accent: AgentColorName } | null = null;

/**
 * A chart draws itself in once, the first time it shows (rare, and it explains the data: its bars grow from zero, its
 * line runs left to right), on the strong ease-out every entrance uses.
 */
const EASE = motion.easeOut;

/**
 * A chart in a message: clean shapes (rounded bars, a smooth
 * line, a round ring) with a fine dither inside in the agent's tones, drawn on Skia from the same cells as
 * the web (`@agenteschat/ui/sky/chart`). Tap a bar, a point or a slice for its value; "Tabela" flips the card
 * to the same data as a table; full screen is a native form sheet with the chart big and its table under it.
 */
export const ChartCard = memo(function ChartCard({
  spec,
  accent = "sky",
}: {
  spec: ChartSpec;
  accent?: AgentColorName;
}) {
  const { t } = useTranslation();
  const c = useColors();
  // Its data names it (`keyOf`): it grows in only the first time it shows, and flipped to its table it comes back as
  // the table when its row comes back into view (`keptOpen`), at the size the list kept for it.
  const [key] = useState(() => keyOf(spec));
  const [table, setTable] = useState(() => keptOpen(`chart-table:${key}`));
  const [still] = useState(() => {
    const seen = drawn.has(key);
    drawn.add(key);
    return seen;
  });
  return (
    <View style={[styles.card, { backgroundColor: c.sunken, borderColor: c.line }]}>
      <View style={styles.top}>
        <View style={styles.titles}>
          <Text variant="label" tone="ink">
            {spec.title}
          </Text>
          {spec.subtitle ? (
            <Text variant="caption" tone="faint">
              {spec.subtitle}
            </Text>
          ) : null}
        </View>
        <PressScale
          to={0.92}
          onPress={() => {
            keepOpen(`chart-table:${key}`, !table);
            setTable(!table);
          }}
          accessibilityRole="switch"
          accessibilityState={{ checked: table }}
          // 30 tall in the card's head: the slop gives it the 44-point target, only up and down so it doesn't reach
          // into the full-screen button beside it.
          hitSlop={{ top: 7, bottom: 7 }}
          style={[styles.pill, table ? { backgroundColor: c.plate } : null]}
          contentStyle={styles.center}
        >
          <Text variant="label" tone={table ? "ink" : "muted"}>
            {t("mobile.chart.table")}
          </Text>
        </PressScale>
        <PressScale
          to={0.88}
          onPress={() => {
            opened = { spec, accent };
            router.push("/chart");
          }}
          accessibilityRole="button"
          accessibilityLabel={t("mobile.code.fullScreen")}
          hitSlop={7}
          style={styles.tool}
          contentStyle={styles.center}
        >
          <Icon name="expand" size={18} color={c.muted} />
        </PressScale>
      </View>
      <View style={styles.body}>
        {table ? <ChartTable spec={spec} /> : <ChartView spec={spec} accent={accent} still={still} />}
      </View>
    </View>
  );
});

/** The full screen chart (`/chart`, a sheet): the chart big, its table under it. */
export function ChartSheet() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  // The sheet's scroll view (dragging at its top moves the sheet).
  const scroll = useRef<ScrollViewInstance>(null);
  useRouteSheetScrollable(scroll);
  const chart = opened;
  if (!chart) {
    return (
      // Opened again with nothing to show (the app started over on it): said as every empty place says it, with the
      // sheet's bar to close it.
      <View style={styles.sheet}>
        <SheetBar onClose={() => router.back()} />
        <View style={styles.gone}>
          <EmptyState size="panel" icon="chart" title={t("mobile.chart.gone")} />
        </View>
      </View>
    );
  }
  return (
    <ScrollView
      ref={scroll}
      style={styles.flex}
      // The bar (× alone) rides pinned at the top, on the sheet's color as the chart passes under it.
      stickyHeaderIndices={[0]}
      contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}
    >
      <SheetBar onClose={() => router.back()} />
      {/* The title on a row of its own under the bar, the sheet's whole width: never cut beside its buttons. */}
      <Text variant="title" style={styles.sheetTitle}>
        {chart.spec.title}
      </Text>
      <View style={styles.sheetBody}>
        {chart.spec.subtitle ? (
          <Text variant="footnote" tone="faint">
            {chart.spec.subtitle}
          </Text>
        ) : null}
        <ChartView spec={chart.spec} accent={chart.accent} big />
        <ChartTable spec={chart.spec} />
      </View>
    </ScrollView>
  );
}

/** The chart itself, with no card around it: a message's chart card, and a chart inside a live block (ADR 0113). */
export function ChartView({
  spec,
  accent,
  big = false,
  still = false,
}: {
  spec: ChartSpec;
  accent: AgentColorName;
  big?: boolean;
  /** Drawn at once, without growing in (already seen). */
  still?: boolean;
}) {
  switch (spec.type) {
    case "bar":
      return spec.vertical || spec.series.length > 1 ? (
        <SeriesBars spec={spec} accent={accent} big={big} still={still} />
      ) : (
        <Bars spec={spec} accent={accent} big={big} still={still} />
      );
    case "line":
      return <Line spec={spec} accent={accent} big={big} still={still} />;
    case "pie":
      return <Pie spec={spec} accent={accent} big={big} />;
    default:
      return <BigNumber spec={spec} accent={accent} big={big} still={still} />;
  }
}

function ChartTable({ spec }: { spec: ChartSpec }) {
  const c = useColors();
  const { t, i18n } = useTranslation();
  const { header, rows } = chartTable(spec, i18n.language, {
    item: t("mobile.chart.item"),
    share: t("mobile.chart.share"),
  });
  const cell = (text: string): Inline[] => [{ kind: "text", text }];
  return (
    <Table
      header={header.map(cell)}
      rows={rows.map((r) => r.map(cell))}
      align={header.map((_, j) => (j ? "right" : "left"))}
      surface={c.sunken}
    />
  );
}

/* ---------- pieces ---------- */

function useWidth(): [number, (e: LayoutChangeEvent) => void] {
  const [width, setWidth] = useState(0);
  return [width, (e) => setWidth(Math.round(e.nativeEvent.layout.width))];
}

/** What was tapped, under the chart ("first_trip_soft · 15%"). */
export function Picked({ text }: { text: string | null }) {
  const reduced = useReducedMotion();
  // Each pick's words fade in over the last one's place.
  return (
    <Animated.View key={text ?? ""} entering={reduced || !text ? undefined : FadeIn.duration(160)}>
      <Text variant="footnote" tone="muted" style={styles.picked} numberOfLines={1}>
        {text ?? " "}
      </Text>
    </Animated.View>
  );
}

/* ---------- bars ---------- */

function Bars({ spec, accent, big, still }: { spec: ChartSpec; accent: AgentColorName; big: boolean; still: boolean }) {
  const { i18n } = useTranslation();
  const values = spec.series[0]?.values ?? [];
  const max = Math.max(0, ...values) || 1;
  const [rail, onRail] = useWidth();
  const [picked, setPicked] = useState<number | null>(null);
  const height = big ? 20 : 14;
  return (
    <View style={styles.bars}>
      {spec.labels.map((label, i) => {
        const value = values[i] ?? 0;
        return (
          <Pressable
            // biome-ignore lint/suspicious/noArrayIndexKey: the rows of one chart, in order
            key={i}
            onPress={() => setPicked((p) => (p === i ? null : i))}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${formatChartValue(value, spec.unit, i18n.language)}`}
            style={({ pressed }) => [
              styles.barRow,
              picked !== null && picked !== i ? styles.dim : null,
              pressed && styles.pressed,
            ]}
          >
            <Text variant="footnote" tone="ink2" numberOfLines={1} style={styles.barLabel}>
              {label}
            </Text>
            <View style={[styles.rail, { height }]} onLayout={i === 0 ? onRail : undefined}>
              <Bar
                width={rail * (Math.max(0, value) / max)}
                height={height}
                accent={accent}
                lead={value === max}
                still={still}
              />
            </View>
            <Text variant="footnote" tone="ink" style={styles.barValue}>
              {formatChartValue(value, spec.unit, i18n.language)}
            </Text>
          </Pressable>
        );
      })}
      <Picked
        text={
          picked === null
            ? null
            : `${spec.labels[picked]} · ${formatChartValue(values[picked] ?? 0, spec.unit, i18n.language)}`
        }
      />
    </View>
  );
}

function Bar({
  width,
  height,
  accent,
  lead,
  still,
}: {
  width: number;
  height: number;
  accent: AgentColorName;
  lead: boolean;
  still: boolean;
}) {
  const c = useColors();
  const reduced = useReducedMotion() || still;
  const grown = useSharedValue(reduced ? width : 0);
  useEffect(() => {
    grown.value = reduced ? width : withTiming(width, { duration: 600, easing: EASE });
  }, [width, reduced, grown]);
  // The bar grows by its clip, on the canvas: the cells stay where they are drawn, and no view is laid out again
  // while it grows (a width that changes every frame laid the row out every frame).
  const clip = useDerivedValue(() =>
    Skia.RRectXY(Skia.XYWHRect(0, 0, Math.max(0, grown.value), height), BAR_RADIUS, BAR_RADIUS),
  );
  const cols = Math.max(1, Math.round(width / CHART_CELL));
  const rows = Math.max(1, Math.round(height / CHART_CELL));
  const ramp = useMemo(() => chartRamp(accent), [accent]);
  const cells = useMemo(() => barCells(cols, rows, lead), [cols, rows, lead]);
  return (
    <View style={[StyleSheet.absoluteFill, styles.railTrack, { backgroundColor: c.plate }]}>
      {width > 0 ? (
        <Canvas style={{ width, height }}>
          <Group clip={clip}>
            <CellImage cells={cells} cols={cols} rows={rows} tones={ramp} cell={CHART_CELL} />
          </Group>
        </Canvas>
      ) : null}
    </View>
  );
}

/**
 * Bars of several series (side by side, or stacked as parts of each label's total) or going up as columns, as the web
 * draws them: plain fills, one tone of the agent's per series, a legend naming them. Tap a label for its values.
 */
function SeriesBars({
  spec,
  accent,
  big,
  still,
}: {
  spec: ChartSpec;
  accent: AgentColorName;
  big: boolean;
  still: boolean;
}) {
  const { i18n } = useTranslation();
  const { scheme } = useTheme();
  const c = useColors();
  const dark = scheme === "dark";
  const reduced = useReducedMotion() || still;
  const bars = useMemo(() => barSegments(spec), [spec]);
  const slices = useMemo(() => chartSlices(accent, dark), [accent, dark]);
  const [picked, setPicked] = useState<number | null>(null);
  const one = spec.series.length === 1;
  const tone = (k: number) => (one ? chartInk(accent, dark) : seriesTone(slices, k, spec.series.length));
  const vertical = spec.vertical === true;
  const stacked = spec.stacked === true;
  const lanes = stacked ? 1 : spec.series.length;
  const total = (i: number) => spec.series.reduce((a, s) => a + (s.values[i] ?? 0), 0);
  // Stacked, parts meet square and only each stack's free end is rounded.
  const corners = (end: boolean) =>
    !stacked ? null : !end ? styles.square : vertical ? styles.roundTop : styles.roundEnd;
  const track = (i: number) => (
    <View
      style={[
        styles.seriesTrack,
        vertical
          ? [styles.flex, stacked && styles.stackRoom]
          : [styles.clip, { height: 14 + 6 * (lanes - 1), backgroundColor: c.plate }],
      ]}
    >
      {vertical && stacked ? (
        // On its own stack, however short, so it reads as that column's total.
        <Text
          variant="caption"
          tone="ink2"
          numberOfLines={1}
          style={[styles.columnTotal, { bottom: `${Math.max(0, ...(bars[i] ?? []).map((b) => b.to)) * 100}%` }]}
        >
          {formatChartValue(total(i), spec.unit, i18n.language)}
        </Text>
      ) : null}
      {(bars[i] ?? []).map((b) => {
        const lane = `${((stacked ? 0 : b.series) / lanes) * 100}%` as const;
        const size = `${100 / lanes}%` as const;
        const length = `${(b.to - b.from) * 100}%` as const;
        const from = `${b.from * 100}%` as const;
        return (
          <Animated.View
            key={b.series}
            entering={reduced ? undefined : FadeIn.duration(400)}
            style={[
              styles.seriesBar,
              corners(b.end),
              { backgroundColor: tone(b.series) },
              vertical
                ? { left: lane, width: size, height: length, bottom: from }
                : { top: lane, height: size, width: length, left: from },
            ]}
          />
        );
      })}
    </View>
  );
  const press = (i: number) => ({
    onPress: () => setPicked((p) => (p === i ? null : i)),
    accessibilityRole: "button" as const,
    accessibilityLabel: barPointText(spec, i, i18n.language),
  });
  return (
    <View>
      {vertical ? (
        <>
          <View style={[styles.columns, { height: big ? 240 : 150, borderBottomColor: c.line }]}>
            {spec.labels.map((_, i) => (
              <Pressable
                // biome-ignore lint/suspicious/noArrayIndexKey: the labels of one chart, in order
                key={i}
                {...press(i)}
                style={({ pressed }) => [
                  styles.column,
                  picked !== null && picked !== i ? styles.dim : null,
                  pressed && styles.pressed,
                ]}
              >
                {track(i)}
              </Pressable>
            ))}
          </View>
          <View style={styles.columnLabels}>
            {spec.labels.map((l, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the labels, in order
              <Text key={i} variant="caption" tone="faint" numberOfLines={1} style={styles.columnLabel}>
                {l}
              </Text>
            ))}
          </View>
        </>
      ) : (
        <View style={styles.bars}>
          {spec.labels.map((label, i) => (
            <Pressable
              // biome-ignore lint/suspicious/noArrayIndexKey: the rows of one chart, in order
              key={i}
              {...press(i)}
              style={({ pressed }) => [
                styles.barRow,
                picked !== null && picked !== i ? styles.dim : null,
                pressed && styles.pressed,
              ]}
            >
              <Text variant="footnote" tone="ink2" numberOfLines={1} style={styles.barLabel}>
                {label}
              </Text>
              <View style={styles.rail}>{track(i)}</View>
              <Text variant="footnote" tone="ink" style={styles.barValue}>
                {stacked
                  ? formatChartValue(total(i), spec.unit, i18n.language)
                  : spec.series.map((s) => formatChartValue(s.values[i] ?? 0, spec.unit, i18n.language)).join(" · ")}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {!one ? <SeriesLegend spec={spec} tone={tone} /> : null}
      <Picked text={picked === null ? null : barPointText(spec, picked, i18n.language)} />
    </View>
  );
}

/** Names each series of a chart beside its tone. */
function SeriesLegend({ spec, tone }: { spec: ChartSpec; tone: (k: number) => string }) {
  return (
    <View style={styles.seriesLegend}>
      {spec.series.map((s, k) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the series, in order
        <View key={k} style={styles.legendRow}>
          <View style={[styles.swatch, { backgroundColor: tone(k) }]} />
          <Text variant="caption" tone="muted">
            {s.name}
          </Text>
        </View>
      ))}
    </View>
  );
}

/* ---------- line ---------- */

/** The line and its dithered area; `spark` draws it bare (no points, no labels), as a widget's trend (ADR 0135). */
export function Line({
  spec,
  accent,
  big,
  spark = false,
  height,
  still = false,
}: {
  spec: ChartSpec;
  accent: AgentColorName;
  big: boolean;
  spark?: boolean;
  height?: number;
  still?: boolean;
}) {
  const { i18n } = useTranslation();
  const { scheme } = useTheme();
  const c = useColors();
  const dark = scheme === "dark";
  const reduced = useReducedMotion() || still;
  const [width, onLayout] = useWidth();
  const h = height ?? (big ? 240 : 150);
  const values = spec.series[0]?.values ?? [];
  const [picked, setPicked] = useState<number | null>(null);
  // Every series on one scale; the first draws with its area and points, the others as dashed lines over it.
  const lines = useMemo(
    () =>
      width > 10 && values.length > 1
        ? seriesLinePoints(
            spec.series.map((s) => s.values),
            width,
            h,
          )
        : [],
    [width, h, values, spec.series],
  );
  const points = lines[0] ?? [];
  const stroke = useMemo(() => (points.length ? Skia.Path.MakeFromSVGString(smoothPath(points)) : null), [points]);
  const others = useMemo(
    () => lines.slice(1).map((pts) => (pts.length > 1 ? Skia.Path.MakeFromSVGString(smoothPath(pts)) : null)),
    [lines],
  );
  const slices = useMemo(() => chartSlices(accent, dark), [accent, dark]);
  const several = spec.series.length > 1;
  const cols = Math.round(width / CHART_CELL);
  const rows = Math.round(h / CHART_CELL);
  const area = useMemo(
    () => (points.length ? areaCells(cols, rows, lineTops(points, cols)) : new Uint8Array(0)),
    [points, cols, rows],
  );
  // The dither cut on the curve itself, so it meets the stroke with no gap and no steps.
  const clip = useMemo(
    () => (points.length > 1 ? Skia.Path.MakeFromSVGString(areaClip(points, width, h)) : null),
    [points, width, h],
  );
  const [near, far] = chartAreaTones(accent, dark);
  const tones = useMemo(() => [null, near, far], [near, far]);
  const ink = chartInk(accent, dark);
  const drawn = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!stroke) return;
    drawn.value = reduced ? 1 : withTiming(1, { duration: 700, easing: EASE });
  }, [stroke, reduced, drawn]);
  const peak = values.indexOf(Math.max(...values));
  const pick = (x: number) => {
    let i = 0;
    points.forEach((p, j) => {
      if (Math.abs(p[0] - x) < Math.abs((points[i]?.[0] ?? 0) - x)) i = j;
    });
    setPicked((p) => (p === i ? null : i));
  };
  return (
    <View>
      <Pressable
        onLayout={onLayout}
        onPress={spark ? undefined : (e) => pick(e.nativeEvent.locationX)}
        style={{ height: h }}
      >
        {width > 0 && stroke ? (
          <Canvas style={{ width, height: h }}>
            <Group clip={clip ?? undefined}>
              <CellImage cells={area} cols={cols} rows={rows} tones={tones} cell={CHART_CELL} />
            </Group>
            {others.map((path, k) =>
              path ? (
                <Path
                  // biome-ignore lint/suspicious/noArrayIndexKey: the series, in order
                  key={k}
                  path={path}
                  color={seriesTone(slices, k + 1, spec.series.length)}
                  style="stroke"
                  strokeWidth={1.8}
                  end={drawn}
                >
                  <DashPathEffect intervals={[4, 4]} />
                </Path>
              ) : null,
            )}
            <Path
              path={stroke}
              color={ink}
              style="stroke"
              strokeWidth={big ? 2.4 : 1.8}
              strokeCap="round"
              end={drawn}
            />
            {!spark &&
              points.map(([x, y], i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the points, in order
                <Group key={i}>
                  <Circle cx={x} cy={y} r={i === peak || i === picked ? 4.5 : 3} color={i === peak ? ink : c.sunken} />
                  <Circle
                    cx={x}
                    cy={y}
                    r={i === peak || i === picked ? 4.5 : 3}
                    color={ink}
                    style="stroke"
                    strokeWidth={2}
                  />
                </Group>
              ))}
          </Canvas>
        ) : null}
      </Pressable>
      {!spark ? (
        <>
          <View style={styles.xLabels}>
            {spec.labels.map((l, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the labels, in order
              <Text key={i} variant="caption" tone="faint">
                {l}
              </Text>
            ))}
          </View>
          {several ? (
            <SeriesLegend spec={spec} tone={(k) => (k === 0 ? ink : seriesTone(slices, k, spec.series.length))} />
          ) : null}
          <Picked text={picked === null ? null : barPointText(spec, picked, i18n.language)} />
        </>
      ) : null}
    </View>
  );
}

/* ---------- pie ---------- */

function Pie({ spec, accent, big }: { spec: ChartSpec; accent: AgentColorName; big: boolean }) {
  const { i18n } = useTranslation();
  const { scheme } = useTheme();
  const size = big ? 200 : 128;
  const shares = useMemo(() => chartShares(spec), [spec]);
  const slices = useMemo(() => chartSlices(accent, scheme === "dark"), [accent, scheme]);
  const values = spec.series[0]?.values ?? [];
  const total = values.reduce((a, b) => a + b, 0);
  const [picked, setPicked] = useState<number | null>(null);
  const side = Math.round(size / CHART_CELL);
  const cells = useMemo(() => ringCells(side, shares), [side, shares]);
  // A slice's tone by its place, round the palette again past its end.
  const tones = useMemo(() => shares.map((_, i) => slices[i % slices.length]), [shares, slices]);
  // The ring's clean edges as the clip: the outer circle clockwise, the inner one the other way (a hole).
  const ring = useMemo(() => {
    const c = size / 2;
    const r = c * 0.575;
    return Skia.Path.MakeFromSVGString(
      `M0,${c} a${c},${c} 0 1,1 ${2 * c},0 a${c},${c} 0 1,1 ${-2 * c},0 Z` +
        `M${c - r},${c} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0 Z`,
    );
  }, [size]);
  return (
    <View>
      <View style={styles.pie}>
        <View style={{ width: size, height: size }}>
          <Canvas style={{ width: size, height: size }}>
            {ring ? (
              <Group clip={ring}>
                <CellImage cells={cells} cols={side} rows={side} tones={tones} cell={CHART_CELL} />
              </Group>
            ) : (
              <CellImage cells={cells} cols={side} rows={side} tones={tones} cell={CHART_CELL} />
            )}
          </Canvas>
          <View style={[StyleSheet.absoluteFill, styles.pieCenter]} pointerEvents="none">
            <Text variant="title" tone="ink" style={styles.num}>
              {formatChartValue(total, spec.unit, i18n.language)}
            </Text>
            <Text variant="caption" tone="faint">
              {spec.series[0]?.name}
            </Text>
          </View>
        </View>
        <View style={styles.legend}>
          {spec.labels.map((label, i) => (
            <Pressable
              // biome-ignore lint/suspicious/noArrayIndexKey: the slices, in order
              key={i}
              onPress={() => setPicked((p) => (p === i ? null : i))}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${formatChartValue(values[i] ?? 0, spec.unit, i18n.language)}`}
              style={({ pressed }) => [
                styles.legendRow,
                picked !== null && picked !== i ? styles.dim : null,
                pressed && styles.pressed,
              ]}
            >
              <View style={[styles.swatch, { backgroundColor: slices[i % slices.length] }]} />
              <Text variant="footnote" tone="ink2" numberOfLines={1} style={styles.flex}>
                {label}
              </Text>
              <Text variant="footnote" tone="ink" style={styles.num}>
                {formatChartValue(Math.round((shares[i] ?? 0) * 100), "%", i18n.language)}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Picked
        text={
          picked === null
            ? null
            : `${spec.labels[picked]} · ${formatChartValue(values[picked] ?? 0, spec.unit, i18n.language)}`
        }
      />
    </View>
  );
}

/* ---------- number ---------- */

function BigNumber({
  spec,
  accent,
  big,
  still,
}: {
  spec: ChartSpec;
  accent: AgentColorName;
  big: boolean;
  still: boolean;
}) {
  const { i18n } = useTranslation();
  const c = useColors();
  const hasLine = spec.labels.length > 1 && (spec.series[0]?.values.length ?? 0) > 1;
  return (
    <View style={styles.number}>
      <View>
        <Text style={[styles.numValue, { color: c.ink, fontSize: big ? 64 : 40, lineHeight: big ? 68 : 44 }]}>
          {formatChartValue(spec.value ?? 0, spec.unit, i18n.language)}
        </Text>
        {spec.delta ? (
          <Text variant="label" style={{ color: c.ok }}>
            {spec.delta}
          </Text>
        ) : null}
      </View>
      {hasLine ? (
        <View style={styles.flex}>
          <Line spec={spec} accent={accent} big={big} spark height={big ? 100 : 52} still={still} />
        </View>
      ) : null}
    </View>
  );
}

/** A bar's rounded ends, its track's and its fill's. */
const BAR_RADIUS = 6;

const styles = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  top: { flexDirection: "row", alignItems: "flex-start", gap: 4, paddingLeft: 14, paddingRight: 4, paddingTop: 10 },
  titles: { flex: 1, gap: 2, paddingTop: 4 },
  pill: { minHeight: 30, paddingHorizontal: 10, borderRadius: 15 },
  tool: { height: 30, width: 32, borderRadius: 15 },
  center: { alignItems: "center", justifyContent: "center" },
  body: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 12 },
  bars: { gap: 8 },
  barRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  dim: { opacity: 0.5 },
  pressed: { opacity: 0.6 },
  barLabel: { width: "34%" },
  rail: { flex: 1 },
  railTrack: { borderRadius: BAR_RADIUS, overflow: "hidden" },
  barValue: { minWidth: 44, textAlign: "right", fontWeight: "600", fontVariant: ["tabular-nums"] },
  xLabels: { flexDirection: "row", justifyContent: "space-between", paddingTop: 6, paddingHorizontal: 2 },
  seriesTrack: { position: "relative", borderRadius: BAR_RADIUS },
  clip: { overflow: "hidden" },
  stackRoom: { marginTop: 20 },
  seriesBar: { position: "absolute", borderRadius: 3 },
  square: { borderRadius: 0 },
  roundTop: { borderRadius: 0, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  roundEnd: { borderRadius: 0, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  columns: { flexDirection: "row", alignItems: "stretch", gap: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  column: { flex: 1, minWidth: 0 },
  columnTotal: {
    position: "absolute",
    left: 0,
    right: 0,
    lineHeight: 16,
    textAlign: "center",
    paddingBottom: 4,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  columnLabels: { flexDirection: "row", gap: 6, paddingTop: 6 },
  columnLabel: { flex: 1, minWidth: 0, textAlign: "center" },
  seriesLegend: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 4, paddingTop: 10 },
  picked: { paddingTop: 8, fontVariant: ["tabular-nums"] },
  pie: { flexDirection: "row", alignItems: "center", gap: 16 },
  pieCenter: { alignItems: "center", justifyContent: "center" },
  legend: { flex: 1, gap: 6 },
  legendRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  swatch: { width: 9, height: 9, borderRadius: 2 },
  num: { fontVariant: ["tabular-nums"] },
  flex: { flex: 1 },
  number: { flexDirection: "row", alignItems: "flex-end", gap: 14 },
  numValue: { fontWeight: "700", letterSpacing: -0.5, fontVariant: ["tabular-nums"] },
  sheet: { flex: 1 },
  gone: { flex: 1, justifyContent: "center", padding: 24 },
  sheetTitle: { paddingHorizontal: 16 },
  sheetBody: { paddingHorizontal: 16, paddingTop: 14, gap: 20 },
});
