import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { type PopMode, setPopLeave } from "@/features/preview/pop";
import { router } from "@/ui/navigation";
import { useTheme } from "@/ui/theme";

/**
 * Measuring builds only: the pushed screen of the pop walk (`index`). Leaving it updates its state and goes back in
 * the same turn, as a press would: the update moves a view (`flatten`: a wrapper's pointerEvents lets Fabric flatten
 * it, which moves its box to the screen's view; `reorder`: two keyed boxes swap), and expo-router dispatches the back
 * one commit later, so the pop can be mounted after the screen's exit transition started.
 */
export default function PreviewPopDetail() {
  const { colors } = useTheme();
  const { mode } = useLocalSearchParams<{ mode: PopMode }>();
  const [leaving, setLeaving] = useState(false);
  useEffect(
    () =>
      setPopLeave(() => {
        setLeaving(true);
        router.back();
      }),
    [],
  );
  if (mode === "reorder") {
    return (
      <View style={[styles.fill, { backgroundColor: colors.bg }]}>
        {(leaving ? ["b", "a"] : ["a", "b"]).map((key) => (
          <View key={key} style={[styles.box, { backgroundColor: key === "a" ? colors.agent : colors.ok }]} />
        ))}
      </View>
    );
  }
  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      <View style={styles.wrapper} pointerEvents={leaving ? "box-none" : "none"}>
        <View style={[styles.box, { backgroundColor: colors.agent }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16 },
  wrapper: { position: "absolute", top: 120, left: 40 },
  box: { width: 80, height: 80, borderRadius: 12 },
});
