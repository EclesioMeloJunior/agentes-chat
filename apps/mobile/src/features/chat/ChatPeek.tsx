import { memo, useEffect } from "react";
import { type NativeScrollEvent, type NativeSyntheticEvent, PixelRatio, StyleSheet, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, {
  type AnimatedRef,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useEvent,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { PERF_BENCH } from "@/lib/perf-bench";
import { haptics, useReducedMotion } from "@/ui";
import { stage } from "../preview/stage";
import { AgentFace } from "../shared/Face";
import { armedAfter, keyboardAtRest, nextPull, PEEK_SIZE, pastEnd, peekPose } from "./peek";

/** Every frame of a scroll, and the finger taking and leaving the list. */
const PULL_EVENTS = ["onScroll", "onScrollBeginDrag", "onScrollEndDrag"];

/**
 * What `useEvent` hands back at run time: the handler an animated component registers on its own view. Here it goes on
 * the list's scroll view, which the keyboard's list renders and only lends through a ref, the way Reanimated's own
 * `useScrollOffset` and the keyboard library's scroll state register theirs. Without it (another version), no peek.
 */
interface ViewEvents {
  workletEventHandler?: {
    registerForEvents(tag: number): void;
    unregisterFromEvents(tag: number): void;
  };
}

/** The tap as the face arrives: once per pull, from the UI thread. */
const tap = () => haptics.light();

/**
 * How far the conversation is pulled past its last message (points), read on the UI thread from the list's own scroll
 * events: the offset, the content's and the list's heights and the bottom inset the keyboard's list keeps (the
 * keyboard and the dock), all from the same event, so they always agree with the bounce the person sees. No React
 * state and nothing on the JS thread per frame. Only past the end and only from the person's pull (`nextPull`); off
 * (`enabled` false) nothing is listened to.
 *
 * iOS only: there the list bounces past its end and says so in its offset. Android's list stops at its end (the
 * stretch is drawn, never reported), so there is no pull to read.
 */
export function usePullPastEnd(scroll: AnimatedRef<Animated.ScrollView>, enabled: boolean): SharedValue<number> {
  const pull = useSharedValue(0);
  const dragging = useSharedValue(false);
  const keyboard = useReanimatedKeyboardAnimation();
  const handler = useEvent<NativeSyntheticEvent<NativeScrollEvent>>((e) => {
    "worklet";
    if (e.eventName.endsWith("onScrollBeginDrag")) dragging.set(true);
    else if (e.eventName.endsWith("onScrollEndDrag")) dragging.set(false);
    const past = pastEnd(
      e.contentOffset.y,
      e.contentSize.height,
      e.layoutMeasurement.height,
      e.contentInset.top,
      e.contentInset.bottom,
    );
    const next = nextPull(pull.get(), past, dragging.get(), keyboardAtRest(keyboard.progress.get()));
    if (next !== pull.get()) pull.set(next);
  }, PULL_EVENTS);
  useEffect(() => {
    const events = (handler as unknown as ViewEvents).workletEventHandler;
    if (!enabled || !events) return;
    return scroll.observe((tag) => {
      if (!tag) return;
      events.registerForEvents(tag);
      return () => {
        events.unregisterFromEvents(tag);
        // A list replaced during a pull never sends the end of the bounce.
        dragging.set(false);
        pull.set(0);
      };
    });
  }, [scroll, handler, enabled, dragging, pull]);
  // A measuring build's preview holds the list as a finger would (`stage.hold`), so an offset it sets past the end reads
  // as a pull in its pictures. Nothing in any other build.
  useEffect(() => {
    if (!PERF_BENCH || !enabled) return;
    const hold = (on: boolean) => dragging.set(on);
    stage.hold = hold;
    return () => {
      if (stage.hold === hold) stage.hold = null;
    };
  }, [dragging, enabled]);
  return pull;
}

/**
 * The conversation's agent peeking up from behind the dock as the person pulls past the last message, looking up at
 * them: it rises with the pull (transform and opacity only, straight from the scroll's offset), arrives with one light
 * tap as the pull reaches its line, and goes back down with the bounce. The zero-height anchor sits at the start
 * of the dock's content, centered on the flat part of the capsule. It follows the keyboard, the fold and changes
 * in the field's height in the same layout pass. Only the still portrait moves, above the backdrop and its blur.
 */
export const ChatPeek = memo(function ChatPeek({ agentId, pull }: { agentId: string; pull: SharedValue<number> }) {
  const reduced = useReducedMotion();
  const scale = PixelRatio.get();
  const armed = useSharedValue(false);
  // On the frame the pull crosses the line, nothing else leaves the UI thread.
  useAnimatedReaction(
    () => pull.get(),
    (now) => {
      const was = armed.get();
      const next = armedAfter(was, now);
      if (next === was) return;
      armed.set(next);
      if (next) scheduleOnRN(tap);
    },
  );
  const face = useAnimatedStyle(() => {
    const pose = peekPose(pull.get(), reduced, scale);
    return { opacity: pose.opacity, transform: [{ translateY: pose.y }] };
  }, [reduced, scale]);
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.anchor}
    >
      <View style={styles.box}>
        <Animated.View style={face}>
          <AgentFace agentId={agentId} size={PEEK_SIZE} live={false} framed={false} gaze="up" />
        </Animated.View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  anchor: { height: 0, alignSelf: "center", width: PEEK_SIZE },
  box: {
    position: "absolute",
    bottom: -StyleSheet.hairlineWidth,
    width: PEEK_SIZE,
    height: PEEK_SIZE,
    overflow: "hidden",
  },
});
