import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import ReanimatedSwipeable, {
  type SwipeableMethods,
  SwipeDirection,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
  interpolate,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { haptics } from "./haptics";
import { Icon, type IconName } from "./Icon";
import { Text } from "./Text";

/** What a swipe does: its word and icon on the pane, the pane's color and the word's color on it. */
export interface SwipeAction {
  label: string;
  icon: IconName;
  color: string;
  ink: string;
  onAction: () => void;
}

/** The pane's width: the row opens this far, and letting go past half of it leaves it open. */
const PANE = 92;
/** Pulled at least this far, the swipe is the action itself (the system's full swipe); short of it, the row waits open. */
const FULL = 200;
/**
 * How far the finger goes sideways before the row takes it (the library's 10 points by default). A scroll down that
 * drifted that much sideways before the list took it (Android's list waits about 8 points) slid the row instead, as if
 * to pin it: a row now waits until a drag is clearly sideways, so a scroll stays a scroll.
 */
const SIDEWAYS = 24;

const ANDROID = Platform.OS === "android";
/**
 * Android: Material 3's swipe to act (SwipeToDismissBox). The row follows the finger, the action's color and its 24dp
 * icon under it, and letting go past 56 (its default positional threshold) or with a fling does the action, then the
 * row settles back. No panes to tap, no word: the icon sits 16 in from the row's edge, where a list row's own start.
 */
const ACT_AT = 56;
const ACT_ICON = 24;
const ACT_INSET = 16;

/** One action, or two side by side (Fixar · Silenciar), on a side. */
type Side = SwipeAction | readonly SwipeAction[] | undefined;
const actionsOf = (side: Side): readonly SwipeAction[] => (side ? ("label" in side ? [side] : side) : []);

/**
 * The rows waiting open on their panes (iOS: Android's never wait). A swipe of the screen's own that takes a right
 * move before a row does (Chats' swipe to You, `features/you-sky`) closes them instead while any waits, as the
 * system's lists close an open row on the next touch.
 */
type RowRef = { readonly current: SwipeableMethods | null };
const waitingRows = new Set<RowRef>();
const waitingListeners = new Set<() => void>();
const subscribeWaiting = (listener: () => void) => {
  waitingListeners.add(listener);
  return () => {
    waitingListeners.delete(listener);
  };
};
const anyWaiting = () => waitingRows.size > 0;
/** A row settling open, or closing or leaving. */
const noteWaiting = (row: RowRef, open: boolean) => {
  if (waitingRows.has(row) === open) return;
  if (open) waitingRows.add(row);
  else waitingRows.delete(row);
  for (const listener of waitingListeners) listener();
};

/** Whether any row waits open on its panes. */
export function useRowWaitingOpen(): boolean {
  return useSyncExternalStore(subscribeWaiting, anyWaiting, anyWaiting);
}

/** Closes every row waiting open. */
export function closeWaitingRows(): void {
  for (const row of [...waitingRows]) row.current?.close();
}

/**
 * A list row that swipes to an action, as the system's lists do: the row follows the finger (on the UI thread),
 * revealing the action's color under all of it and its pane with the icon and the word, always whole. As the system's
 * lists: letting go past half the pane leaves the row open on its panes (a light tap as it catches) and a tap on a pane
 * does it; pulling all the way (`FULL`) with one action on that side is the action itself, felt as the finger first
 * crosses that line, so letting go needs no second tap. A short swipe never acts on
 * its own (it used to, past 46 points: a look at the pane pinned the row and closed it). `left` is revealed by swiping right, `right` by swiping left. The row's content must be opaque (it covers
 * the panes).
 *
 * On Android a swipe is Material's instead (`ACT_AT`): one action a side, the side's first (the others stay in the
 * row's other ways to them), done as the finger lets go past the line, felt once as it first crosses it.
 */
export function SwipeRow({ left, right, children }: { left?: Side; right?: Side; children: ReactNode }) {
  const ref = useRef<SwipeableMethods>(null);
  // Counted in `waitingRows` while it waits open; let go of when it closes or leaves.
  useEffect(() => () => noteWaiting(ref, false), []);
  // The farthest the row was pulled in this swipe, read when it settles open.
  const reach = useSharedValue(0);
  const lefts = actionsOf(left);
  const rights = actionsOf(right);
  const run = (action: SwipeAction | undefined, felt = false) => {
    ref.current?.close();
    if (!action) return;
    if (!felt) haptics.light();
    action.onAction();
  };
  // `toward`: the way the row moves to show this side (right for `left`'s panes).
  const panes = (actions: readonly SwipeAction[], toward: 1 | -1) => {
    const [only, ...more] = actions;
    if (!only) return undefined;
    if (ANDROID)
      return (progress: SharedValue<number>, drag: SharedValue<number>) => (
        <Behind action={only} progress={progress} drag={drag} toward={toward} />
      );
    if (more.length === 0)
      return (progress: SharedValue<number>, drag: SharedValue<number>) => (
        <>
          <Reach drag={drag} reach={reach} toward={toward} />
          <Pane action={only} progress={progress} onPress={() => run(only)} />
        </>
      );
    // Two: the outer action's color under the whole row, each pane on its own color, side by side.
    const outer = actions[actions.length - 1] ?? only;
    return (progress: SharedValue<number>) => (
      <>
        <Under color={outer.color} progress={progress} />
        <View style={styles.panes}>
          {actions.map((action) => (
            <Pane key={action.label} action={action} progress={progress} fill={false} onPress={() => run(action)} />
          ))}
        </View>
      </>
    );
  };
  const renderLeft = panes(lefts, 1);
  const renderRight = panes(rights, -1);
  return (
    <ReanimatedSwipeable
      ref={ref}
      dragOffsetFromLeft={SIDEWAYS}
      dragOffsetFromRight={-SIDEWAYS}
      friction={1}
      // Past the panes the row still follows, at half the finger's pace, so a full pull is reachable and feels heavy.
      // Android's row follows the finger all the way, as Material's does.
      overshootFriction={ANDROID ? 1 : 2}
      leftThreshold={ANDROID ? ACT_AT : (PANE * Math.max(1, lefts.length)) / 2}
      rightThreshold={ANDROID ? ACT_AT : (PANE * Math.max(1, rights.length)) / 2}
      {...(renderLeft ? { renderLeftActions: renderLeft } : {})}
      {...(renderRight ? { renderRightActions: renderRight } : {})}
      // Android: let go past the line (or flung), the row would open: it does the side's action and settles back
      // instead, its tick already felt at the line (`Behind`).
      {...(ANDROID
        ? {
            onSwipeableWillOpen: (direction: SwipeDirection) =>
              run((direction === SwipeDirection.RIGHT ? lefts : rights)[0], true),
          }
        : {})}
      // Settled open: pulled all the way with one action, the swipe was it (the row moved right: the left pane's);
      // otherwise the row waits open and the tap marks the moment it caught.
      onSwipeableOpen={(direction) => {
        if (ANDROID) return;
        const side = direction === SwipeDirection.RIGHT ? lefts : rights;
        const full = reach.value >= FULL;
        reach.value = 0;
        noteWaiting(ref, true);
        // Its tap came as the finger crossed `FULL` (`Reach`).
        if (full && side.length === 1) run(side[0], true);
        else haptics.light();
      }}
      onSwipeableClose={() => {
        reach.value = 0;
        noteWaiting(ref, false);
      }}
    >
      {children}
    </ReanimatedSwipeable>
  );
}

/**
 * Keeps the farthest the row was pulled (`drag` is its offset, negative when it moves left), and taps the first time
 * in a swipe the finger crosses `FULL` toward this side's lone action: from then on letting go does it (the farthest
 * pull decides), felt as it comes, as the system's full swipe. Only a side with one action has a full swipe, so only
 * its panes mount this.
 */
function Reach({ drag, reach, toward }: { drag: SharedValue<number>; reach: SharedValue<number>; toward: 1 | -1 }) {
  const armed = useSharedValue(false);
  useAnimatedReaction(
    () => Math.abs(drag.value),
    (now) => {
      if (now > reach.value) reach.value = now;
    },
  );
  useAnimatedReaction(
    () => drag.value * toward,
    (pulled) => {
      if (pulled >= FULL && !armed.value) {
        armed.value = true;
        scheduleOnRN(haptics.light);
      } else if (pulled <= 0) armed.value = false;
    },
  );
  return null;
}

/**
 * Android: what a swipe uncovers, Material's way. The action's color under the whole row and its icon 16 in from the
 * edge the row leaves, growing in as the row nears the line; a tick the first time in a swipe the finger crosses it (a
 * second only after it came back under). The tick is the system's segment tick (`haptics.selection`), the nearest it
 * has to a threshold crossed; a phone without it feels nothing, as Android asks, never a plain tap in its place.
 */
function Behind({
  action,
  progress,
  drag,
  toward,
}: {
  action: SwipeAction;
  progress: SharedValue<number>;
  drag: SharedValue<number>;
  toward: 1 | -1;
}) {
  const armed = useSharedValue(false);
  useAnimatedReaction(
    () => drag.value * toward,
    (pulled) => {
      if (pulled >= ACT_AT && !armed.value) {
        armed.value = true;
        scheduleOnRN(haptics.selection);
      } else if (pulled < ACT_AT) armed.value = false;
    },
  );
  const grow = useAnimatedStyle(() => {
    const k = Math.min(1, progress.value);
    return {
      opacity: interpolate(k, [0, 0.5, 1], [0, 0.6, 1]),
      transform: [{ scale: interpolate(k, [0, 1], [0.7, 1]) }],
    };
  });
  return (
    <>
      <Under color={action.color} progress={progress} />
      {/* As wide as the line: the row "opens" this far, so its progress is how near the line it is. */}
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.act, toward === 1 ? styles.actStart : styles.actEnd]}
      >
        <Animated.View style={grow}>
          <Icon name={action.icon} size={ACT_ICON} color={action.ink} />
        </Animated.View>
      </View>
    </>
  );
}

/** The action's color under the whole row, only while its side shows. */
function Under({ color, progress }: { color: string; progress: SharedValue<number> }) {
  const shown = useAnimatedStyle(() => ({ opacity: progress.value > 0 ? 1 : 0 }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color }, shown]} />;
}

/** One side's pane: the action's color under the whole row (only while its side shows) and its word at the edge. */
function Pane({
  action,
  progress,
  fill = true,
  onPress,
}: {
  action: SwipeAction;
  progress: SharedValue<number>;
  /** Paint the action's color under the whole row (the outer pane); else only under its own width. */
  fill?: boolean;
  onPress: () => void;
}) {
  // The icon and the word grow in as the pane opens.
  const grow = useAnimatedStyle(() => {
    const k = Math.min(1, progress.value);
    return {
      opacity: interpolate(k, [0, 0.5, 1], [0, 0.6, 1]),
      transform: [{ scale: interpolate(k, [0, 1], [0.7, 1]) }],
    };
  });
  return (
    <>
      {fill ? <Under color={action.color} progress={progress} /> : null}
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={action.label}
        style={({ pressed }) => [
          styles.pane,
          !fill && { backgroundColor: action.color },
          pressed ? { opacity: 0.6 } : null,
        ]}
      >
        <Animated.View style={[styles.in, grow]}>
          <Icon name={action.icon} size={20} color={action.ink} />
          <Text variant="caption" numberOfLines={1} style={[styles.word, { color: action.ink }]}>
            {action.label}
          </Text>
        </Animated.View>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  panes: { flexDirection: "row" },
  pane: { width: PANE, alignItems: "center", justifyContent: "center" },
  in: { alignItems: "center", gap: 4 },
  word: { fontWeight: "600" },
  act: { width: ACT_AT, justifyContent: "center" },
  // The row moved right (the left side): the icon at the screen's start; moved left, at its end.
  actStart: { alignItems: "flex-start", paddingLeft: ACT_INSET },
  actEnd: { alignItems: "flex-end", paddingRight: ACT_INSET },
});
