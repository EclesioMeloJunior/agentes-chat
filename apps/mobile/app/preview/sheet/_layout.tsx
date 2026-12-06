import { Sheet } from "@lodev09/react-native-true-sheet/navigation/expo-router";
import { useMemo } from "react";
import { Platform } from "react-native";
import { PERF_BENCH } from "@/lib/perf-bench";
import { LandOn } from "@/ui/navigation";
import { useRouteSheetOptions } from "@/ui/Sheet";

/**
 * Measuring builds only: a sheet with a stack of its own inside, as a section opens from the iPhone's toolbar (the
 * `(sheet)` copy of `app/(app)/(main,sheet)`), over a plain screen, walked by a script
 * (`-perfOpen agenteschat://preview/sheet`). iOS only: Android draws no native stack inside a sheet
 * (react-native-screens needs it under the root view), and the app's Connectors opens there as a pushed screen.
 */
export default function PreviewSheets() {
  return PERF_BENCH && Platform.OS === "ios" ? <Sheets /> : <LandOn href="/" />;
}

function Sheets() {
  const sheet = useRouteSheetOptions();
  const full = useMemo(() => sheet([1]), [sheet]);
  return (
    <Sheet screenOptions={full}>
      <Sheet.Screen name="index" />
      <Sheet.Screen name="stack" options={full} />
    </Sheet>
  );
}
