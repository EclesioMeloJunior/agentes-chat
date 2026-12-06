import { useEffect, useState } from "react";
import { Text as RNText, StyleSheet, View } from "react-native";
import { noteStep } from "@/features/preview/tour";
import { router } from "@/ui/navigation";
import { useTheme } from "@/ui/theme";

const STEPS: { name: string; ms: number; run?: () => void }[] = [
  { name: "under", ms: 2500 },
  { name: "sheet", ms: 4000, run: () => router.push("/preview/sheet/stack" as never) },
  { name: "sheet-pushed", ms: 4000, run: () => router.push("/preview/sheet/stack/detail" as never) },
  { name: "sheet-back", ms: 3500, run: () => router.back() },
  { name: "sheet-closed", ms: 3500, run: () => router.back() },
  { name: "done", ms: 0 },
];

/** Measuring builds only: the screen under the preview's sheet, and the script that opens it and walks its stack. */
export default function PreviewUnder() {
  const { colors } = useTheme();
  const [step, setStep] = useState("start");
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    let at = 1800;
    for (const next of STEPS) {
      timers.push(
        setTimeout(() => {
          next.run?.();
          setStep(next.name);
          noteStep(next.name);
        }, at),
      );
      at += next.ms;
    }
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, []);
  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <RNText style={{ color: colors.ink }}>{step}</RNText>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, alignItems: "center", justifyContent: "center" } });
