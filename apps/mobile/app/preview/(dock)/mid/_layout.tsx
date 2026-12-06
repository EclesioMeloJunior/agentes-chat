import { useMemo } from "react";
import { Platform } from "react-native";
import { SectionSheetStack, useSectionOptions } from "@/features/dock/SectionSheet";
import { PERF_BENCH } from "@/lib/perf-bench";
import { LandOn } from "@/ui/navigation";

/**
 * Measuring builds only: Inbox's section in a sheet at New's height (`../_layout`), its stack and bar the app's
 * (`SectionSheetStack`), so the system's close is pictured in a sheet that stands in from the screen's sides, as New's
 * does. iOS only, as the app's section sheets.
 */
export default function PreviewMidSheet() {
  return PERF_BENCH && Platform.OS === "ios" ? <MidStack /> : <LandOn href="/" />;
}

function MidStack() {
  const section = useSectionOptions();
  const screenOptions = useMemo(() => () => section({ name: "activity" }), [section]);
  return <SectionSheetStack screenOptions={screenOptions} />;
}
