import { type ReactNode, useEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, Platform, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { RowFirstLine } from "./Grouped";
import { haptics } from "./haptics";
import { Icon } from "./Icon";
import { reorderTarget, shiftOf } from "./reorder";
import { GROUPED_ROW } from "./rhythm";
import { motion, useTheme } from "./theme";

const ANDROID = Platform.OS === "android";

/**
 * Android's rows are Material 3's segmented list, as `GroupedList` draws it there (ListItemDefaults.segmentedShapes,
 * SegmentedGap): each row a container of its own, 2 apart, the list's outer corners 16 and the corners between rows 4.
 */
const SEGMENT = { gap: 2, outer: 16, inner: 4 } as const;
/** The room after each row: the segments' gap on Android, none on iOS (its rows touch, a hairline between them). */
const GAP = ANDROID ? SEGMENT.gap : 0;
/** The handle's grip. */
const GRIP = 20;

/**
 * A segment's corners where it stands on screen (`slot`, of rows `0` to `last`): the list's round ones at its two ends,
 * nearly square between rows.
 */
function cornersAt(slot: number, last: number) {
  "worklet";
  const top = slot === 0 ? SEGMENT.outer : SEGMENT.inner;
  const bottom = slot === last ? SEGMENT.outer : SEGMENT.inner;
  return {
    borderTopLeftRadius: top,
    borderTopRightRadius: top,
    borderBottomLeftRadius: bottom,
    borderBottomRightRadius: bottom,
  };
}

interface Drag {
  from: SharedValue<number>;
  to: SharedValue<number>;
  dy: SharedValue<number>;
  /** Each row's height and the gap after it: how far a row moves to take the next one's place. */
  heights: SharedValue<number[]>;
}

/**
 * A list reordered by its handles, as the system's own reorder control: the handle (≡ at the row's end) picks the row
 * up, the others step aside as it passes their middles, and it drops where it is let go (`onMove(from, to)`; the
 * caller shows the new order at once). Rows of any height. Rows with no `handle` stay put and are never passed.
 * Moving up and down by VoiceOver or a menu is the caller's (each row's own actions). On Android each row is a
 * segment of Material 3's list, 2 apart on the page's gray, its corners those of the place it shows in: they follow
 * the rows as they step aside under a held one, and stay with the order a drop lands.
 */
export function ReorderList<T>({
  items,
  keyOf,
  movable,
  canMove,
  onMove,
  disabled = false,
  handleLabel,
  renderItem,
}: {
  items: readonly T[];
  keyOf: (item: T) => string;
  /** The first rows that move; the rest (a skipped account at the end) never do. */
  movable: number;
  /** A row the viewer may move (its own account, or any for an admin); every one when left out. */
  canMove?: (item: T) => boolean;
  onMove: (from: number, to: number) => void;
  disabled?: boolean;
  /** What VoiceOver says the handle is for that row ("Mover Trabalho"). */
  handleLabel: (item: T) => string;
  renderItem: (item: T, index: number) => ReactNode;
}) {
  const { colors } = useTheme();
  const drag: Drag = {
    from: useSharedValue(-1),
    to: useSharedValue(-1),
    dy: useSharedValue(0),
    heights: useSharedValue<number[]>([]),
  };
  // A new order is drawn where the rows now are: nothing stays shifted from the drag that made it.
  const order = items.map(keyOf).join("\n");
  const shown = useRef(order);
  shown.current = order;
  const reset = () => {
    drag.from.set(-1);
    drag.to.set(-1);
    drag.dy.set(0);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on a new order only
  useEffect(reset, [order]);
  const move = (from: number, to: number) => {
    if (from === to) return reset();
    const before = order;
    onMove(from, to);
    // A drop the caller didn't take (the order stays): the row goes back to its place.
    setTimeout(() => {
      if (shown.current === before) reset();
    }, 300);
  };
  return (
    // Android: `GroupedList` holds this list as one row of its own, in one container whose fill would show between
    // the segments; the page's gray laid over it shows there instead, as between any segmented list's rows.
    <View style={ANDROID ? [styles.segments, { backgroundColor: colors.grouped }] : null}>
      {items.map((item, i) => (
        <ReorderRow
          key={keyOf(item)}
          index={i}
          last={items.length - 1}
          drag={drag}
          count={movable}
          handle={i < movable && movable > 1 && (canMove?.(item) ?? true)}
          disabled={disabled}
          label={handleLabel(item)}
          onDrop={move}
          divider={i > 0}
        >
          {renderItem(item, i)}
        </ReorderRow>
      ))}
    </View>
  );
}

function ReorderRow({
  index,
  last,
  drag,
  count,
  handle,
  disabled,
  label,
  onDrop,
  divider,
  children,
}: {
  index: number;
  /** The list's last row's index: where a segment takes the list's bottom corners (Android). */
  last: number;
  drag: Drag;
  count: number;
  handle: boolean;
  disabled: boolean;
  label: string;
  onDrop: (from: number, to: number) => void;
  /**
   * The hairline above it, as a grouped list's rows have, from where the words start. iOS only: Material 3's lists draw
   * none, their rows apart (`SEGMENT`).
   */
  divider: boolean;
  children: ReactNode;
}) {
  const { colors, shadows } = useTheme();
  // Where the row's label reads while the row stands its own marks on that line (a grouped row of more lines than
  // one), so the grip stands there too, never on the middle of three lines; null: the row centres them, the grip too.
  // The handle still reaches the row's whole height for the finger.
  const [lineAt, setLineAt] = useState<number | null>(null);
  const onLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height + GAP;
    drag.heights.modify((all) => {
      "worklet";
      all[index] = h;
      return all;
    });
  };
  const pan = Gesture.Pan()
    .enabled(handle && !disabled)
    .minDistance(0)
    .onStart(() => {
      drag.from.set(index);
      drag.to.set(index);
      scheduleOnRN(haptics.selection);
    })
    .onUpdate((e) => {
      const heights = drag.heights.get().slice(0, count);
      drag.dy.set(e.translationY);
      const to = reorderTarget(heights, index, e.translationY);
      if (to !== drag.to.get()) {
        drag.to.set(to);
        scheduleOnRN(haptics.selection);
      }
    })
    .onFinalize(() => {
      if (drag.from.get() !== index) return;
      const to = drag.to.get();
      const heights = drag.heights.get();
      // Settles in its new place before the list redraws in the new order there.
      let at = 0;
      for (let i = Math.min(index, to); i < Math.max(index, to); i++) at += heights[i + (to > index ? 1 : 0)] ?? 0;
      drag.dy.set(withTiming(to > index ? at : -at, { duration: 120 }, () => scheduleOnRN(onDrop, index, to)));
    });
  const style = useAnimatedStyle(() => {
    const from = drag.from.get();
    const to = drag.to.get();
    const held = from === index;
    const shift = shiftOf(index, from, to, drag.heights.get()[from] ?? 0);
    return {
      zIndex: held ? 2 : 0,
      transform: [{ translateY: held ? drag.dy.get() : withSpring(shift, motion.sheet) }],
      boxShadow: held ? shadows.e2 : "none",
      // Android: the corners of the place the row shows in, the held one's where it would land, one it passed a
      // place up or down (`shiftOf` by a row's single step); with no drag, its own.
      // Android: the corners of the place the row shows in, a row it passed taking its new one; the held row is
      // Material 3's dragged item, round on all four corners wherever it is (16).
      ...(ANDROID
        ? held
          ? {
              borderTopLeftRadius: SEGMENT.outer,
              borderTopRightRadius: SEGMENT.outer,
              borderBottomLeftRadius: SEGMENT.outer,
              borderBottomRightRadius: SEGMENT.outer,
            }
          : cornersAt(index + shiftOf(index, from, to, 1), last)
        : null),
    };
  });
  return (
    <Animated.View
      onLayout={onLayout}
      style={[style, { backgroundColor: colors.raised }, ANDROID ? styles.segment : null]}
    >
      {divider && !ANDROID ? <View style={[styles.divider, { backgroundColor: colors.separator }]} /> : null}
      <View style={styles.row}>
        <RowFirstLine.Provider value={setLineAt}>
          <View style={styles.grow}>{children}</View>
        </RowFirstLine.Provider>
        {handle ? (
          <GestureDetector gesture={pan}>
            <View
              style={[styles.handle, lineAt === null ? null : [styles.handleTop, { paddingTop: lineAt - GRIP / 2 }]]}
              accessible
              accessibilityLabel={label}
              accessibilityState={{ disabled }}
              hitSlop={8}
            >
              <Icon name="grip" size={GRIP} color={colors.faint} />
            </View>
          </GestureDetector>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Android's segments, 2 apart.
  segments: { gap: SEGMENT.gap },
  // A row's own container (Android): a press's ripple keeps to its corners.
  segment: { overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center" },
  // A row with a leading column (its number): the hairline starts at the words, as `GroupedList` draws it.
  divider: { height: StyleSheet.hairlineWidth, marginLeft: GROUPED_ROW.padX + GROUPED_ROW.lead + 12 },
  grow: { flex: 1, minWidth: 0 },
  // The system's reorder control: a 44-point column at the row's end.
  handle: { width: 44, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  // Beside a row of more lines than one, the grip on its label's line (`lineAt`), the column still the row's height.
  handleTop: { justifyContent: "flex-start" },
});
