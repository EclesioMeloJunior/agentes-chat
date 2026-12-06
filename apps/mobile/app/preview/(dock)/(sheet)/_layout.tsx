import type { NativeStackNavigationOptions } from "expo-router";
import { useMemo } from "react";
import { Platform } from "react-native";
import { SECTION_ROUTE } from "@/features/dock/logic";
import { SectionSheetStack, useSectionOptions } from "@/features/dock/SectionSheet";
import { PERF_BENCH } from "@/lib/perf-bench";
import { usePushedOptions, useScrollUnderPushedOptions, useSideInsets, useTheme } from "@/ui";
import { LandOn } from "@/ui/navigation";

/** The sheet opens on a section's first screen, as the app's (`app/(app)/(main,sheet)/_layout.tsx`). */
export const unstable_settings = { anchor: "section/[name]" };

/**
 * Measuring builds only: the stack inside the preview's section sheet, set up as the app's (`SectionSheetStack`, the
 * same first frame for a section, `useSectionOptions`, and its default for a screen pushed inside it). iOS only, as the
 * app's: Android draws no native stack inside a sheet. A store build has none of this.
 */
export default function PreviewSectionSheet() {
  return PERF_BENCH && Platform.OS === "ios" ? <SheetStack /> : <LandOn href="/" />;
}

function SheetStack() {
  const { colors } = useTheme();
  const pushed = usePushedOptions();
  const scrollUnder = useScrollUnderPushedOptions();
  const side = useSideInsets();
  const section = useSectionOptions();
  const screenOptions = useMemo(() => {
    // A pushed screen as the app's stack pushes one by default: its bar over content that scrolls under it.
    const page: NativeStackNavigationOptions = {
      headerShown: false,
      contentStyle: { backgroundColor: colors.bg, ...side },
      gestureEnabled: true,
      ...pushed,
      ...scrollUnder,
    };
    return ({ route }: { route: { name: string; params?: object } }): NativeStackNavigationOptions =>
      route.name === SECTION_ROUTE ? section(route.params) : page;
  }, [colors, pushed, scrollUnder, side, section]);
  return <SectionSheetStack screenOptions={screenOptions} />;
}
