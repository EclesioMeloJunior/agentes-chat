import { StyleSheet } from "react-native";
import { Text } from "@/ui";

/**
 * What a working agent does, under a row's label: in words, never a label (You's agents, Code's sessions). The row's
 * face says it works, in its aura (ADR 0084 §26): no mark of its own beside the words.
 */
export function RowWorkingLine({ text }: { text: string }) {
  return (
    <Text variant="footnote" tone="ink2" numberOfLines={1} style={styles.shrink}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1, minWidth: 0 },
});
