import { ORBIT_LIGHT, ORBIT_RINGS, ORBIT_SPAN, orbitColors, orbitFade, orbitTaper } from "@agenteschat/ui/agent/orbit";
import {
  Canvas,
  createPicture,
  PaintStyle,
  Picture,
  type SkCanvas,
  Skia,
  type SkPaint,
  type SkPicture,
  type SkRect,
  StrokeCap,
} from "@shopify/react-native-skia";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  type FrameInfo,
  type SharedValue,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
} from "react-native-reanimated";
import { useReducedMotion, useTheme } from "@/ui/theme";
import { livingStill, useLivePaused } from "./live";

type Ring = (typeof ORBIT_RINGS)[number];
type Colors = { rings: readonly [string, string]; head: string };
/** Where in its turn each ring's light and the ring itself start, in seconds. */
type Phase = { light: number; roll: number };

/** Points along each piece of the light: enough for a smooth arc at a face's size. */
const PIECE_POINTS = 4;
const PIECE = (ORBIT_LIGHT.arc / ORBIT_LIGHT.steps) * (Math.PI / 180);

/**
 * The rings' steps a second. Their light moves under a point a step at this rate on a face's size, so the display's
 * own rate (up to 120 a second) drew nearly the same thing again and again, each time on the UI thread.
 */
const ORBIT_FPS = 30;
const ORBIT_STEP_MS = 1000 / ORBIT_FPS;
/** A late frame moves the rings on by this much at most: a hitch (or a return from the background) never jumps them. */
const MAX_STEP_MS = 100;

/**
 * Where the light's head is on its ring (radians, in the ring's own frame) at `ms`: its start, then a turn every
 * `turn` seconds, the other way round for a ring that turns back.
 */
function headAngle(ring: Ring, phase: number, ms: number): number {
  "worklet";
  const dir = ring.back ? -1 : 1;
  return (ring.start * Math.PI) / 180 + dir * 2 * Math.PI * ((ms / 1000 + phase) / ring.turn);
}

/**
 * The ring's own angle round the face (degrees) at `ms`: its tilt, then a turn every `|spin|` seconds. `still` rests it
 * at its tilt whatever the clock has reached: Reduce Motion can turn on after the clock ran (the setting resolves after
 * the first frames, or changes while the app is open).
 */
function ringDegrees(ring: Ring, roll: number, ms: number, still: boolean): number {
  "worklet";
  return still ? ring.tilt : ring.tilt + (360 * (ms / 1000 + roll)) / ring.spin;
}

/** One ring of a layer, with the paints it is drawn with (made once, on the JS thread). */
interface LayerRing {
  ring: Ring;
  rx: number;
  ry: number;
  /** Where its light and the ring itself start (`Phase`). */
  light: number;
  roll: number;
  /** The ring itself (the far layer only). */
  oval: { rect: SkRect; paint: SkPaint } | null;
  /** The light's pieces, head first. */
  pieces: readonly SkPaint[];
  /** The dot at the light's head, and its radius. */
  head: SkPaint;
  dot: number;
}

/**
 * One layer of the orbit at `ms`, drawn into `canvas`: each ring centred in the layer and turned round the face, so
 * both layers turn it as one and its light rides it; the ring itself (the far layer); each piece of the light on the
 * layer's half (the far half runs over the top, y < 0), from `step` pieces behind the head to one piece further; and
 * the dot at the head when it is on that half. The order and the paints of the elements it replaces, one per part.
 */
function drawLayer(
  canvas: SkCanvas,
  rings: readonly LayerRing[],
  c: number,
  back: boolean,
  still: boolean,
  ms: number,
) {
  "worklet";
  for (const r of rings) {
    const { ring } = r;
    canvas.save();
    canvas.translate(c, c);
    canvas.rotate(ringDegrees(ring, r.roll, ms, still), 0, 0);
    if (r.oval) canvas.drawOval(r.oval.rect, r.oval.paint);
    const dir = ring.back ? -1 : 1;
    const head = headAngle(ring, r.light, ms);
    for (let step = 0; step < r.pieces.length; step++) {
      const paint = r.pieces[step];
      if (!paint) continue;
      // Paths are immutable in this Skia: made with a builder.
      const p = Skia.PathBuilder.Make();
      let open = false;
      for (let i = 0; i <= PIECE_POINTS; i++) {
        const th = head - dir * (step + i / PIECE_POINTS) * PIECE;
        if (Math.sin(th) < 0 !== back) {
          open = false;
          continue;
        }
        const x = r.rx * Math.cos(th);
        const y = r.ry * Math.sin(th);
        if (open) p.lineTo(x, y);
        else p.moveTo(x, y);
        open = true;
      }
      canvas.drawPath(p.build(), paint);
    }
    if (Math.sin(head) < 0 === back) canvas.drawCircle(r.rx * Math.cos(head), r.ry * Math.sin(head), r.dot, r.head);
    canvas.restore();
  }
}

/** A paint as an element with these props drew it: anti-aliased, its color at `opacity` of its own alpha. */
function paintOf(color: string, opacity: number, stroke?: { width: number; cap: StrokeCap }): SkPaint {
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setColor(Skia.Color(color));
  paint.setAlphaf(paint.getAlphaf() * opacity);
  if (stroke) {
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeWidth(stroke.width);
    paint.setStrokeCap(stroke.cap);
  }
  return paint;
}

/**
 * The orbit's time in ms on the UI thread, in steps of `ORBIT_FPS`, that runs only while `moving`: a still orbit has
 * no frame callback at all. While living things hold still (`livingStill`: a list moving, a screen sliding in, the app
 * in the background) it stays where it is, read on the UI thread itself, and carries on from there, never jumping.
 */
function useOrbitClock(moving: boolean): SharedValue<number> {
  const clock = useSharedValue(0);
  const exact = useSharedValue(0);
  const tick = useCallback(
    (frame: FrameInfo) => {
      "worklet";
      if (livingStill.value) return;
      exact.value += Math.min(frame.timeSincePreviousFrame ?? 0, MAX_STEP_MS);
      const next = Math.floor(exact.value / ORBIT_STEP_MS) * ORBIT_STEP_MS;
      // Written only when it moves: every write draws the layers again.
      if (next > clock.value) clock.value = next;
    },
    [clock, exact],
  );
  const frames = useFrameCallback(tick, false);
  useEffect(() => {
    frames.setActive(moving);
  }, [frames, moving]);
  return clock;
}

/**
 * One layer of the orbit: the far one (behind the face) holds both rings whole and the light on their far halves; the
 * near one only the light on their near halves, so the light passes over the face while no line ever crosses it. One
 * picture per step of the clock, recorded on the UI thread: one value for the whole layer, its paints made once.
 */
function Layer({
  half,
  size,
  clock,
  phases,
  still,
  colors,
  dark,
}: {
  half: "back" | "front";
  size: number;
  clock: SharedValue<number>;
  phases: readonly Phase[];
  still: boolean;
  colors: Colors;
  dark: boolean;
}) {
  const box = size * ORBIT_SPAN;
  const c = box / 2;
  const back = half === "back";
  const rings = useMemo((): LayerRing[] => {
    const width = size > 36 ? 2.6 : 2.2;
    return ORBIT_RINGS.map((ring, i) => {
      const rx = (ring.r * size) / 2;
      const ry = rx * ring.flat;
      const ringColor = colors.rings[i] ?? colors.head;
      return {
        ring,
        rx,
        ry,
        light: phases[i]?.light ?? 0,
        roll: phases[i]?.roll ?? 0,
        oval: back
          ? {
              rect: Skia.XYWHRect(-rx, -ry, rx * 2, ry * 2),
              paint: paintOf(ringColor, dark ? 0.55 : 0.45, { width: size > 36 ? 1.5 : 1.25, cap: StrokeCap.Butt }),
            }
          : null,
        pieces: Array.from({ length: ORBIT_LIGHT.steps }, (_, step) =>
          paintOf(step === 0 ? colors.head : ringColor, orbitFade(step), {
            width: width * orbitTaper(step),
            cap: step === 0 ? StrokeCap.Round : StrokeCap.Butt,
          }),
        ),
        head: paintOf(colors.head, back ? 0.7 : 1),
        dot: (ORBIT_LIGHT.dot * size) / 100,
      };
    });
  }, [size, phases, colors, dark, back]);
  const bounds = useMemo(() => Skia.XYWHRect(0, 0, box, box), [box]);
  // Nothing at all, for a step whose recording failed: nothing on the UI thread may throw.
  const [blank] = useState<SkPicture>(() => createPicture(() => undefined, { width: 1, height: 1 }));
  const picture = useDerivedValue(() => {
    const ms = clock.value;
    try {
      return createPicture((canvas) => drawLayer(canvas, rings, c, back, still, ms), bounds);
    } catch {
      return blank;
    }
  });
  return (
    <Canvas
      pointerEvents="none"
      style={[styles.layer, { width: box, height: box, left: -(box - size) / 2, top: -(box - size) / 2 }]}
    >
      <Picture picture={picture} />
    </Canvas>
  );
}

/**
 * An agent at work (the web's `OrbitGlyph`): its face with two tilted rings around it, in its own colours, each slowly
 * turning round it. The rings
 * stay behind the face; on each a light runs round, a fading arc with a small dot at its head, over the face on the
 * near half and behind it on the far one. Drawn by Skia on the UI thread from a clock that runs only while it moves:
 * still with Reduce Motion and on a screen or a part of one that isn't showing (`LivePause`), held while a list moves.
 * Each face starts at its own point of the turn. The rings take no room: they reach past the face.
 */
export function OrbitFace({ color, size, children }: { color: string; size: number; children: ReactNode }) {
  const reduced = useReducedMotion();
  const paused = useLivePaused();
  const dark = useTheme().scheme === "dark";
  const colors = useMemo(() => orbitColors(color, dark), [color, dark]);
  const [phases] = useState(() =>
    ORBIT_RINGS.map((ring) => ({ light: Math.random() * ring.turn, roll: Math.random() * Math.abs(ring.spin) })),
  );
  const clock = useOrbitClock(!reduced && !paused);
  return (
    <View
      style={{ width: size, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Layer half="back" size={size} clock={clock} phases={phases} still={reduced} colors={colors} dark={dark} />
      {children}
      <Layer half="front" size={size} clock={clock} phases={phases} still={reduced} colors={colors} dark={dark} />
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: "absolute" },
});
