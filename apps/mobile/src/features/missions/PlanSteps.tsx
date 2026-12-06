import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig } from "react-native-reanimated";
import { Icon, LineIcon, Text, useReducedMotion } from "@/ui";
import { AgentFace } from "../shared/Face";
import { useColors } from "../shared/hooks";

/**
 * A plan's steps, one row each: done ticked, the one at work led by its agent's face in its aura (ADR 0084 §26), one
 * waiting on you a clock, the rest a circle. The mission screen's plan and a code session's pinned plan (ADR 0215 §14).
 */
export function PlanSteps({
  items,
  agentId,
}: {
  items: readonly { id?: string; title: string; status: string }[];
  /** Whose plan it is: its face leads the step at work. */
  agentId: string | null;
}) {
  const { t } = useTranslation();
  const c = useColors();
  // A step's mark changes as it moves on; nothing moves with reduced motion.
  const reduced = useReducedMotion();
  const fade = reduced ? {} : { entering: FadeIn.duration(160), exiting: FadeOut.duration(120) };
  return (
    // The marks there when the plan shows don't fade in; only a step that moves on does.
    <LayoutAnimationConfig skipEntering>
      {items.map((it, i) => (
        <View
          key={it.id ?? i}
          style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}
        >
          {/* On the item's first line, however many lines it takes; the face on its capitals. */}
          <LineIcon variant="body" size={18} mark={it.status === "doing"}>
            {/* Keyed by the step's state: a step moving on cross-fades its mark. */}
            <Animated.View key={it.status} {...fade} style={styles.st}>
              {it.status === "done" ? (
                <Icon name="check" size={18} color={c.ok} />
              ) : it.status === "doing" ? (
                <AgentFace agentId={agentId} size={18} mode="run" live={false} />
              ) : it.status === "waiting_you" ? (
                <Icon name="clock" size={18} color={c.muted} />
              ) : (
                <Icon name="circle" size={18} color={c.faint} />
              )}
            </Animated.View>
          </LineIcon>
          <View style={styles.grow}>
            <Text
              variant="body"
              tone={it.status === "done" ? "muted" : it.status === "todo" ? "ink2" : "ink"}
              style={it.status === "doing" || it.status === "waiting_you" ? styles.bold : undefined}
            >
              {it.title}
            </Text>
            {it.status === "doing" || it.status === "waiting_you" ? (
              <Text variant="small" tone="muted">
                {t(it.status === "doing" ? "mobile.mission.plan.doing" : "mobile.mission.plan.waiting")}
              </Text>
            ) : null}
          </View>
        </View>
      ))}
    </LayoutAnimationConfig>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  st: { width: 22, height: 18, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1 },
  bold: { fontWeight: "600" },
});
