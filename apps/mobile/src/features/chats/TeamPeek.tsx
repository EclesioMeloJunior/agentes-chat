import { memo, useContext, useMemo } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  type AnimatedRef,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { haptics, TabFoot, useReducedMotion } from "@/ui";
import { SearchSlot } from "@/ui/searchSlot";
import { usePullPastEnd } from "../chat/ChatPeek";
import { armedAfter, PEEK_SIZE } from "../chat/peek";
import { AgentFace } from "../shared/Face";
import { TEAM_PEEK_GAP, teamFacePose, teamPeekFloor, teamPeekSpan, teamRow } from "./team-peek";

/** The tap as the last face arrives: once per pull, from the UI thread. */
const tap = () => haptics.light();

/**
 * The end of Chats (iOS, `LargeTitleScreen`'s `pastEnd`): pulled past its last row, the team peeks up from behind
 * the tab bar (on the iPhone's bottom toolbar, from the top of its search field), the right hand in the middle first,
 * the others out from it, looking up at the person; the phone taps once as the last one arrives, and they go back down
 * with the bounce. The conversation's peek (`ChatPeek`) with a row of faces: the same pull read on the UI thread, the
 * same numbers, transform and opacity only, still frames, no touch.
 *
 * `agents`: who peeks (`teamPeekers`), their ids joined by spaces, so the row is drawn again only for another team.
 */
export const TeamPeek = memo(function TeamPeek({
  scroll,
  agents,
}: {
  scroll: AnimatedRef<Animated.ScrollView>;
  agents: string;
}) {
  // The root carries the iPhone's bottom toolbar: its search's slot, as for the fade under the toolbar.
  const toolbar = useContext(SearchSlot) !== null;
  const { width } = useWindowDimensions();
  // Across the screen on the tab bar; over the search field on the toolbar, as many faces as its straight top holds.
  const span = teamPeekSpan(width, toolbar);
  const row = useMemo(() => teamRow(agents ? agents.split(" ").slice(0, span.faces) : []), [agents, span.faces]);
  const pull = usePullPastEnd(scroll, row.length > 0);
  const reduced = useReducedMotion();
  const safe = useSafeAreaInsets();
  const foot = useContext(TabFoot);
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
  if (row.length === 0) return null;
  const lastRank = Math.max(...row.map((f) => f.rank));
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      // Its bottom edge is the top of what stands at the foot (`teamPeekFloor`): the tab bar's (the work-along strip's
      // when one stands on it), or on the iPhone the bottom toolbar's glass. Below it, cut. Its sides: the screen's, or
      // the search field's (`teamPeekSpan`).
      style={[
        styles.box,
        { left: span.left, right: span.right, bottom: teamPeekFloor(safe.bottom, foot?.height ?? 0, toolbar) },
      ]}
    >
      {row.map((f) => (
        <TeamFace key={f.id} agentId={f.id} pull={pull} rank={f.rank} lastRank={lastRank} reduced={reduced} />
      ))}
    </View>
  );
});

function TeamFace({
  agentId,
  pull,
  rank,
  lastRank,
  reduced,
}: {
  agentId: string;
  pull: SharedValue<number>;
  rank: number;
  lastRank: number;
  reduced: boolean;
}) {
  const style = useAnimatedStyle(() => {
    const pose = teamFacePose(pull.get(), rank, lastRank, reduced);
    return { opacity: pose.opacity, transform: [{ translateY: pose.y }] };
  }, [rank, lastRank, reduced]);
  return (
    <Animated.View style={style}>
      <AgentFace agentId={agentId} size={PEEK_SIZE} live={false} framed={false} gaze="up" />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // A row, centered between its sides, as tall as a face; what is below its bottom edge is cut, so the faces come up
  // from behind the bar.
  box: {
    position: "absolute",
    height: PEEK_SIZE,
    flexDirection: "row",
    justifyContent: "center",
    gap: TEAM_PEEK_GAP,
    overflow: "hidden",
  },
});
