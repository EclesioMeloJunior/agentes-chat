import { Text as RNText, StyleSheet, View } from "react-native";
import { POP_MODES, type PopMode, popLeave } from "@/features/preview/pop";
import { type TourStep, useTour } from "@/features/preview/tour";
import { logPerf } from "@/lib/perf-bench";
import { router } from "@/ui/navigation";
import { useTheme } from "@/ui/theme";

/** Rounds of each way of moving a view: the issue's reproduction crashed on most pops of a release build. */
const ROUNDS = 12;
/** Long enough for a push or a pop to finish on a slow emulator before the next. */
const STEP_MS = 1100;

/** Each round: the screen pushed, then left in the same turn as the update that moves its view. */
function rounds(mode: PopMode): TourStep[] {
  return Array.from({ length: ROUNDS }, (_, i) => [
    {
      name: `pop-${mode}-${i}-open`,
      ms: STEP_MS,
      quiet: true,
      run: () => router.push(`/preview/pop/detail?mode=${mode}` as never),
    },
    {
      name: `pop-${mode}-${i}-leave`,
      ms: STEP_MS,
      quiet: true,
      run: () => {
        logPerf("popRound", `${mode} ${i}`);
        popLeave();
      },
    },
  ]).flat();
}

const STEPS: TourStep[] = [
  { name: "pop-start", ms: 2500 },
  ...POP_MODES.flatMap(rounds),
  { name: "pop-end", ms: 2500 },
  { name: "done", ms: 0 },
];

/** Measuring builds only: the screen the walk starts from and comes back to (`_layout`). */
export default function PreviewPopHome() {
  const { colors } = useTheme();
  const step = useTour(STEPS);
  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <RNText style={{ color: colors.ink }}>{step}</RNText>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, alignItems: "center", justifyContent: "center" } });
