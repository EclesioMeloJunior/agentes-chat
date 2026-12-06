import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text as RNText, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { Count } from "./Count";
import type { FilterItem, FiltersProps } from "./Filters";
import { haptics } from "./haptics";
import { Icon } from "./Icon";
import { RADIUS } from "./radius";
import { TOUCH } from "./rhythm";
import { rippleOf } from "./ripple";
import { systemText } from "./Text";
import { useTheme } from "./theme";
import { CHROME_MAX_SCALE, weights } from "./type-scale";

export type SegmentedProps = FiltersProps & {
  /**
   * As wide as its box, the segments sharing it evenly (a screen's views, as the tasks' List · Board).
   * `fit`: each as wide as its words first, so long labels stay on one line (a form's choice).
   */
  wide?: boolean | "fit";
  /** `page`: the views of a whole screen (a proposal's or a document's views): 44 tall, a finger's target whole. */
  size?: "page";
};

/** The track's inset around the segments. */
const PAD = 3;
/** A segment's height inside the track: 34 (40 with the track), a screen's views 38 (44, a finger's target whole). */
const SEGMENT_H = 34;
const PAGE_SEGMENT_H = 38;

const ANDROID = Platform.OS === "android";

/**
 * A segmented control, touch first. iOS: a capsule track in the tonal fill a finger presses (`tonal`), the chosen
 * segment a raised capsule that slides to a new choice; 40 tall (a screen's views 44), each segment's target grown to
 * 44. Android: Material 3's connected button group (`ConnectedButtons`).
 */
export function Segmented(props: SegmentedProps) {
  return ANDROID ? <ConnectedButtons {...props} /> : <SlidingSegments {...props} />;
}

function SlidingSegments({ items, value, onChange, wide = false, size }: SegmentedProps) {
  const page = size === "page";
  const segment = page ? PAGE_SEGMENT_H : SEGMENT_H;
  const height = segment + 2 * PAD;
  const radius = RADIUS.full;
  const { colors, shadows, motion, reducedMotion } = useTheme();
  const [boxes, setBoxes] = useState<Record<string, { x: number; width: number }>>({});
  const at = boxes[value];
  const x = useSharedValue(0);
  const width = useSharedValue(0);
  // The first place is taken at once; only a change of choice slides.
  const placed = useRef(false);
  useEffect(() => {
    if (!at) return;
    const timing = { duration: reducedMotion || !placed.current ? 0 : motion.base, easing: motion.easeOut };
    x.value = withTiming(at.x, timing);
    width.value = withTiming(at.width, timing);
    placed.current = true;
  }, [at, x, width, reducedMotion, motion]);
  const plate = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }], width: width.value }));
  const raised = { backgroundColor: colors.raised, boxShadow: `${shadows.e1}, ${shadows.top}` };
  return (
    <View
      style={{
        flexDirection: "row",
        padding: PAD,
        borderRadius: radius,
        backgroundColor: colors.tonal,
        alignSelf: wide ? "stretch" : "flex-start",
      }}
      accessibilityRole="tablist"
    >
      {at ? (
        <Animated.View
          pointerEvents="none"
          style={[{ position: "absolute", left: 0, top: PAD, bottom: PAD, borderRadius: radius }, raised, plate]}
        />
      ) : null}
      {items.map((item) => {
        const on = item.key === value;
        const off = item.disabled === true && !on;
        return (
          <Pressable
            key={item.key}
            disabled={off}
            onPress={() => {
              if (!on) haptics.selection();
              onChange(item.key);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: on, disabled: off }}
            accessibilityLabel={item.accessibilityLabel}
            onLayout={(e) => {
              const { x: left, width: w } = e.nativeEvent.layout;
              setBoxes((b) =>
                b[item.key]?.x === left && b[item.key]?.width === w ? b : { ...b, [item.key]: { x: left, width: w } },
              );
            }}
            style={({ pressed }) => [
              wide === "fit" ? { flexGrow: 1 } : wide ? { flex: 1 } : null,
              pressed && !on ? { opacity: 0.6 } : null,
              off ? { opacity: 0.45 } : null,
            ]}
            // The slop gives a segment the 44 a finger needs, past the track's own padding.
            hitSlop={{
              top: Math.max(0, (TOUCH - height) / 2) + PAD,
              bottom: Math.max(0, (TOUCH - height) / 2) + PAD,
            }}
          >
            <View
              style={[
                {
                  minHeight: segment,
                  paddingHorizontal: 14,
                  borderRadius: radius,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                },
                on && !at ? raised : null,
              ]}
            >
              {item.icon ? <Icon name={item.icon} size={13} color={on ? colors.ink : colors.muted} /> : null}
              <RNText
                maxFontSizeMultiplier={CHROME_MAX_SCALE}
                style={[systemText("subhead", weights.semibold), { color: on ? colors.ink : colors.muted }]}
              >
                {item.label}
              </RNText>
              {item.count !== undefined ? <Count value={item.count} size={15} color={colors.faint} /> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Android's group (Material 3's connected button group, ConnectedButtonGroupSmallTokens, and its buttons'
 * ButtonSmallTokens): 40 tall, 2 apart, the group's outer corners full and the inner ones 8, full on the chosen one and
 * 4 under the finger; 16 at the sides, 20dp icons 8 from the words. Each target grows to Material's 48 above and below
 * (4 each way), the group carrying the same slop so a touch there reaches its buttons.
 */
const GROUP = { height: 40, gap: 2, inner: 8, pressedInner: 4, padX: 16, icon: 20, iconGap: 8 } as const;
const GROUP_SLOP = { top: 4, bottom: 4 } as const;
/** A button's words: Material's LabelLarge (14/20, medium, 0.1 of tracking). */
const LABEL_LARGE = { ...systemText("subhead", weights.medium), letterSpacing: 0.1 };
/** How a button's corners morph: Material's fast spatial spring (damping ratio 0.9, stiffness 1400, unit mass). */
const SHAPE_SPRING = { mass: 1, stiffness: 1400, damping: 2 * 0.9 * Math.sqrt(1400) };

/**
 * The chosen button is filled in ink with the page's color on it, the others in the tonal fill with the muted words.
 * No thumb slides, no tick: each button answers with the system's ripple, clipped to its shape.
 */
function ConnectedButtons({ items, value, onChange, wide = false }: SegmentedProps) {
  return (
    <View
      hitSlop={GROUP_SLOP}
      style={{ flexDirection: "row", gap: GROUP.gap, alignSelf: wide ? "stretch" : "flex-start" }}
      accessibilityRole="tablist"
    >
      {items.map((item, i) => {
        const on = item.key === value;
        const off = item.disabled === true && !on;
        return (
          <ConnectedButton
            key={item.key}
            item={item}
            on={on}
            off={off}
            first={i === 0}
            last={i === items.length - 1}
            wide={wide}
            onPress={() => onChange(item.key)}
          />
        );
      })}
    </View>
  );
}

function ConnectedButton({
  item,
  on,
  off,
  first,
  last,
  wide,
  onPress,
}: {
  item: FilterItem;
  on: boolean;
  off: boolean;
  first: boolean;
  last: boolean;
  wide: boolean | "fit";
  onPress: () => void;
}) {
  const { colors, reducedMotion } = useTheme();
  const [pressed, setPressed] = useState(false);
  const full = GROUP.height / 2;
  // As Material's toggle buttons: the finger's shape first, then the chosen one's.
  const inner = pressed ? GROUP.pressedInner : on ? full : GROUP.inner;
  const corner = useSharedValue(inner);
  useEffect(() => {
    corner.value = reducedMotion ? inner : withSpring(inner, SHAPE_SPRING);
  }, [inner, reducedMotion, corner]);
  // Every corner named: the group's ends keep theirs full, the inner ones morph.
  const shape = useAnimatedStyle(() => ({
    borderTopLeftRadius: first ? full : corner.value,
    borderBottomLeftRadius: first ? full : corner.value,
    borderTopRightRadius: last ? full : corner.value,
    borderBottomRightRadius: last ? full : corner.value,
  }));
  const ink = on ? colors.bg : colors.muted;
  return (
    // The clip carries the shape (a ripple fills its view's box) and the slop, so a touch above or below reaches in.
    <Animated.View
      hitSlop={GROUP_SLOP}
      style={[wide === "fit" ? { flexGrow: 1 } : wide ? { flex: 1 } : null, { overflow: "hidden" }, shape]}
    >
      <Pressable
        disabled={off}
        onPress={onPress}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        accessibilityRole="tab"
        accessibilityState={{ selected: on, disabled: off }}
        accessibilityLabel={item.accessibilityLabel}
        hitSlop={GROUP_SLOP}
        android_ripple={rippleOf(colors.ripple)}
        style={{
          minHeight: GROUP.height,
          paddingHorizontal: GROUP.padX,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: GROUP.iconGap,
          backgroundColor: on ? colors.ink : colors.tonal,
          opacity: off ? 0.45 : 1,
        }}
      >
        {item.icon ? <Icon name={item.icon} size={GROUP.icon} color={ink} /> : null}
        <RNText maxFontSizeMultiplier={CHROME_MAX_SCALE} style={[LABEL_LARGE, { color: ink }]}>
          {item.label}
        </RNText>
        {item.count !== undefined ? <Count value={item.count} size={14} weight={weights.medium} color={ink} /> : null}
      </Pressable>
    </Animated.View>
  );
}
