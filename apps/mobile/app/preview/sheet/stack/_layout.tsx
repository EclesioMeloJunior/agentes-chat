import type { NativeStackNavigationOptions } from "expo-router";
import { useMemo } from "react";
import { SectionSheetStack } from "@/features/dock/SectionSheet";
import { usePushedOptions, useScrollUnderPushedOptions, useTheme } from "@/ui";

/**
 * Measuring builds only: the stack inside the preview's sheet, set up as a section sheet's (`SectionSheetStack`), on
 * the grouped gray of Connectors' screens.
 */
export default function PreviewSheetStack() {
  const { colors } = useTheme();
  const pushed = usePushedOptions();
  const scrollUnder = useScrollUnderPushedOptions();
  const screenOptions = useMemo(() => {
    const options: NativeStackNavigationOptions = {
      contentStyle: { backgroundColor: colors.grouped },
      gestureEnabled: true,
      ...pushed,
      ...scrollUnder,
    };
    return () => options;
  }, [colors, pushed, scrollUnder]);
  return <SectionSheetStack screenOptions={screenOptions} />;
}
