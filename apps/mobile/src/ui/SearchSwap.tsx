import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  type AnimatedRef,
  measure,
  type SharedValue,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { LivePause } from "@/agent/live";
import { ReadableColumn } from "./pane";
import { rootOpacity, SEARCH_RISE, searchIn, searchLift, searchOut } from "./search-swap";
import { motion, useReducedMotion } from "./theme";

/** The search's content comes in on the theme's arrival (`motion.base`), and leaves a little faster (`motion.fast`). */
const SEARCH_IN = { duration: motion.base, easing: motion.easeOut };
const SEARCH_OUT = { duration: motion.fast, easing: motion.easeOut };

/** Where a swap takes the list: `n` counts the swaps, so going to the same place twice still goes. */
interface Move {
  n: number;
  to: number;
}

/**
 * Where the list is: the scroll view's frame less its content's top (`top`, a mark at it that never moves). It reads
 * the layout the scroll view last reported, which is the list's own once it rests, as it does when the search comes
 * in or is closed.
 */
function offsetOf(scroll: AnimatedRef<Animated.ScrollView>, top: AnimatedRef<Animated.View>): number | null {
  "worklet";
  const frame = measure(scroll);
  const mark = measure(top);
  return frame && mark ? frame.pageY - mark.pageY : null;
}

/**
 * The swap, on the UI thread: where the list goes, how far the content leaving is shifted so it stays put, which one
 * holds the list's place, and the fade. Its values change together and the styles and the scroll that read them run
 * in the same frame, so nothing on the screen jumps.
 */
function swapSearch(
  on: boolean,
  scroll: AnimatedRef<Animated.ScrollView>,
  top: AnimatedRef<Animated.View>,
  rest: SharedValue<number>,
  rootAt: SharedValue<number>,
  aside: SharedValue<number>,
  rootShift: SharedValue<number>,
  searchShift: SharedValue<number>,
  move: SharedValue<Move>,
  k: SharedValue<number>,
) {
  "worklet";
  if (on) {
    const now = offsetOf(scroll, top) ?? rest.get();
    const { to, shift } = searchIn(now, rest.get());
    rootAt.set(now);
    rootShift.set(shift);
    searchShift.set(0);
    aside.set(1);
    move.set({ n: move.get().n + 1, to });
    k.set(withTiming(1, SEARCH_IN));
    return;
  }
  const now = offsetOf(scroll, top) ?? rootAt.get();
  const { to, shift } = searchOut(now, rootAt.get());
  searchShift.set(shift);
  rootShift.set(0);
  aside.set(0);
  move.set({ n: move.get().n + 1, to });
  k.set(withTiming(0, SEARCH_OUT));
}

export interface SearchSwapProps {
  /** The search's content is in view (`SearchSlot.active`). */
  active: boolean;
  /** The search's content (`SearchSlot.body`). */
  body: ReactNode;
  /** The root's list, the scroll view the bar follows: both contents are in it. */
  scroll: AnimatedRef<Animated.ScrollView>;
  /** The list's offset at which its content's top meets the bar's foot (the search's top). */
  rest: number;
  /**
   * The root's scroll from its rest, for what its content draws from it (the large title's fade, the sky): while the
   * root is set aside it holds where the root was, so nothing in it moves as the list goes to the search's top.
   */
  y?: SharedValue<number>;
  /** The root's content, handed its scroll (`y`, held while set aside). */
  children: (y: SharedValue<number>) => ReactNode;
}

/**
 * A tab root's content and its search's, in the root's own scroll view (`LargeTitleScreen`), so the bar follows either
 * as it does the list (its scroll edge, the large title's fold, the tap on the status bar). As the search comes in the
 * root's content crossfades into the search's, which rises a few points as it comes (`SEARCH_RISE`), on the UI thread;
 * as it leaves, the way back, a little faster. The root's content is never unmounted: set aside, it holds still
 * (`LivePause`), takes no touch and is hidden from VoiceOver, and the list goes back to where it was scrolled. With
 * Reduce Motion the contents only fade. The search's content stays as it last was while it fades out (a close clears
 * the words first).
 */
export function SearchSwap({ active, body, scroll, rest, y, children }: SearchSwapProps) {
  const reduced = useReducedMotion();
  // The search's content is in the tree while it is in view, and while it leaves.
  const [shown, setShown] = useState(active);
  if (active && !shown) setShown(true);
  const latest = useRef(active);
  latest.current = active;
  const hide = useCallback(() => {
    if (!latest.current) setShown(false);
  }, []);
  const lastBody = useRef(body);
  if (active) lastBody.current = body;

  const top = useAnimatedRef<Animated.View>();
  // 0: the root's content in view, 1: the search's (the fade between them).
  const k = useSharedValue(active ? 1 : 0);
  // 1: the search's content holds the list's place, the root's set aside over it.
  const aside = useSharedValue(active ? 1 : 0);
  const restAt = useSharedValue(rest);
  // The list's offset as the search came in: where it goes back to.
  const rootAt = useSharedValue(rest);
  const rootShift = useSharedValue(0);
  const searchShift = useSharedValue(0);
  const move = useSharedValue<Move>({ n: 0, to: rest });
  useEffect(() => {
    restAt.set(rest);
  }, [restAt, rest]);

  const applied = useRef(active);
  useEffect(() => {
    if (applied.current === active) return;
    applied.current = active;
    scheduleOnUI(swapSearch, active, scroll, top, restAt, rootAt, aside, rootShift, searchShift, move, k);
  }, [active, scroll, top, restAt, rootAt, aside, rootShift, searchShift, move, k]);

  // The list goes where the swap takes it in the frame the contents trade places: this runs with their styles.
  useAnimatedReaction(
    () => move.get(),
    (to, before) => {
      if (before !== null && to.n !== before.n) scrollTo(scroll, 0, to.to, false);
    },
  );
  // Once the search's content has faded out, it leaves the tree.
  useAnimatedReaction(
    () => aside.get() === 0 && k.get() === 0,
    (gone, before) => {
      if (gone && before === false) scheduleOnRN(hide);
    },
  );

  const still = useSharedValue(0);
  const live = y ?? still;
  const rootY = useDerivedValue(() => (aside.get() ? rootAt.get() - restAt.get() : live.get()));
  const rise = reduced ? 0 : SEARCH_RISE;
  const rootStyle = useAnimatedStyle(() => ({
    position: aside.get() ? ("absolute" as const) : ("relative" as const),
    opacity: rootOpacity(k.get()),
    transform: [{ translateY: rootShift.get() }],
  }));
  const searchStyle = useAnimatedStyle(() => ({
    position: aside.get() ? ("relative" as const) : ("absolute" as const),
    opacity: k.get(),
    transform: [{ translateY: searchShift.get() + searchLift(k.get(), rise) }],
  }));

  return (
    <>
      <Animated.View ref={top} collapsable={false} style={styles.top} />
      <Animated.View
        style={[styles.layer, rootStyle]}
        pointerEvents={active ? "none" : "auto"}
        accessibilityElementsHidden={active}
        importantForAccessibility={active ? "no-hide-descendants" : "auto"}
      >
        <LivePause paused={active}>{children(rootY)}</LivePause>
      </Animated.View>
      {shown ? (
        <Animated.View
          style={[styles.layer, searchStyle]}
          pointerEvents={active ? "auto" : "none"}
          accessibilityElementsHidden={!active}
          importantForAccessibility={active ? "auto" : "no-hide-descendants"}
        >
          <ReadableColumn>{active ? body : lastBody.current}</ReadableColumn>
        </Animated.View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // The content's top: nothing, never moved.
  top: { height: 0 },
  // In the list's flow, or over it from its top while set aside (the position is the swap's).
  layer: { top: 0, left: 0, right: 0 },
});
