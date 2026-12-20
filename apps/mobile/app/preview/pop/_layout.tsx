import { Stack } from "expo-router";
import { PERF_BENCH } from "@/lib/perf-bench";
import { LandOn } from "@/ui/navigation";

/**
 * Measuring builds only: a plain native stack whose pushed screen moves one of its views in the same press that goes
 * back, as many of the app's screens do (a state update, then `router.back()`), walked by a script
 * (`agenteschat://preview/pop`: android.yml's `screens` with `tours: preview/pop`). Android crashed on that pop when
 * the screen's exit transition held the view the update moves (react-native-screens#5202, our patch's `PendingMoves`);
 * the walk ends with "pop-end" only if the app is still up. A store build has none of this.
 */
export default function PreviewPopStack() {
  return PERF_BENCH ? <Stack /> : <LandOn href="/" />;
}
