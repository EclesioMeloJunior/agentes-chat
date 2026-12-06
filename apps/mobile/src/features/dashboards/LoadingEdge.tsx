import type { AgentColorName } from "@agenteschat/ui/agent/engine";
import { Canvas, Path, Skia, SweepGradient, vec } from "@shopify/react-native-skia";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useDerivedValue } from "react-native-reanimated";
import { useLivePaused } from "@/agent/live";
import { useDrawingClock } from "@/sky/clock";
import { useReducedMotion, useTheme } from "@/ui";
import { mixHex, widgetTones } from "./logic";

/** One turn of the light round the card. */
const TURN_MS = 2600;
/** The edge's width. */
const EDGE = 1.5;

/** A color with no alpha left: the light fades to the same hue, never through gray. */
const clear = (hex: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? `${hex}00` : "transparent");

/** The card's outline: its three round corners and the cut one (bottom left), inset by half the edge. */
function edgePath(width: number, height: number, round: number, cut: number): string {
  const i = EDGE / 2;
  const r = Math.max(0, Math.min(round, width / 2, height / 2) - i);
  const c = Math.max(0, cut - i);
  const w = width - i;
  const h = height - i;
  return [
    `M${i + r},${i}`,
    `H${w - r}`,
    `A${r},${r} 0 0 1 ${w},${i + r}`,
    `V${h - r}`,
    `A${r},${r} 0 0 1 ${w - r},${h}`,
    `H${i + c}`,
    `A${c},${c} 0 0 1 ${i},${h - c}`,
    `V${i + r}`,
    `A${r},${r} 0 0 1 ${i + r},${i}`,
    "Z",
  ].join(" ");
}

/**
 * While its agent works on a widget (building or updating it): a light in the agent's tone runs round the card's edge,
 * a head and a fading trail, as the orbit's light does round a face (the web's card does the same). Only its shader
 * turns, on the UI thread, from the drawing clock (no frame while still, off screen or under a pushed screen). With
 * reduced motion the edge holds still, whole, in a light tone of the agent's.
 */
export function LoadingEdge({
  color,
  round,
  cut,
}: {
  color: AgentColorName;
  /** The card's corners and its cut one. */
  round: number;
  cut: number;
}) {
  const { colors: c, scheme } = useTheme();
  const dark = scheme === "dark";
  const reduced = useReducedMotion();
  const paused = useLivePaused();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const moving = !reduced && !paused && box.width > 0;
  const clock = useDrawingClock(moving);
  const { stroke } = widgetTones(color, dark);
  const path = useMemo(
    () => (box.width > 0 ? Skia.Path.MakeFromSVGString(edgePath(box.width, box.height, round, cut)) : null),
    [box.width, box.height, round, cut],
  );
  const center = vec(box.width / 2, box.height / 2);
  // The light's turn: only the gradient rotates, round the card's middle; the outline stays put.
  const turn = useDerivedValue(() => [{ rotate: ((clock.get() % TURN_MS) / TURN_MS) * Math.PI * 2 }]);
  // The faint whole edge under the light, and the light: transparent most of the way round, then the trail to its head.
  const faint = mixHex(stroke, c.raised, 0.22);
  const trail = mixHex(stroke, c.raised, 0.55);
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setBox((b) =>
          b.width === Math.round(width) && b.height === Math.round(height)
            ? b
            : { width: Math.round(width), height: Math.round(height) },
        );
      }}
    >
      {path ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Path path={path} style="stroke" strokeWidth={EDGE} color={reduced ? mixHex(stroke, c.raised, 0.4) : faint} />
          {reduced ? null : (
            <Path path={path} style="stroke" strokeWidth={EDGE}>
              <SweepGradient
                c={center}
                origin={center}
                transform={turn}
                colors={[clear(stroke), clear(stroke), trail, stroke, clear(stroke)]}
                positions={[0, 0.55, 0.85, 0.995, 1]}
              />
            </Path>
          )}
        </Canvas>
      ) : null}
    </View>
  );
}
