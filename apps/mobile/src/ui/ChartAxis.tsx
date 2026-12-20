import { type AxisTick, axisOffsets } from "@agenteschat/ui/sky/chart";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text, textLineOf } from "./Text";
import { useFontScale } from "./text-scale";

/** Measure each label at the reader's text size. The row keeps its height while the measurements arrive. */
export function ChartAxis({
  ticks,
  width,
  gap,
  accessibilityLabel,
}: {
  ticks: AxisTick[];
  width: number;
  gap?: number;
  /** The full axis when the chart doesn't already speak its points. */
  accessibilityLabel?: string;
}) {
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const height = textLineOf("caption", useFontScale()).height;
  const offsets = axisOffsets(ticks, sizes, width, gap);
  return (
    <View
      style={[styles.axis, { height }]}
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
      accessibilityElementsHidden={!accessibilityLabel}
      importantForAccessibility={accessibilityLabel ? "yes" : "no-hide-descendants"}
    >
      {ticks.map((tick) => {
        const left = offsets.get(tick);
        return (
          <Text
            key={`${tick.x}:${tick.label}`}
            variant="caption"
            numberOfLines={1}
            tone={tick.today ? "ink" : "muted"}
            onLayout={(e) => {
              const w = Math.ceil(e.nativeEvent.layout.width);
              setSizes((old) => (old[tick.label] === w ? old : { ...old, [tick.label]: w }));
            }}
            style={[styles.tick, { opacity: left === undefined ? 0 : 1, transform: [{ translateX: left ?? 0 }] }]}
          >
            {tick.label}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  axis: { marginTop: 4, overflow: "hidden" },
  tick: { position: "absolute", left: 0, fontVariant: ["tabular-nums"] },
});
