import { useTranslation } from "react-i18next";
import { Platform, StyleSheet, View } from "react-native";
import { Count, Icon, IconButton, PressScale, useTheme } from "@/ui";
import { BadgedBarButton } from "@/ui/headerActions";
import { useColors, useDirectory } from "../shared/hooks";
import { useAgentTasks } from "./hooks";
import { type AgentTaskView, tasksBadge } from "./logic";
import { TaskMark } from "./parts";

/** While an agent's DM is open its tasks are asked again this often (its work there also comes live). */
const DM_POLL_MS = 15_000;

/** An agent's tasks for its DM's header: null while it has none (or for no agent). */
export function useDmAgentTasks(agentId: string | null) {
  return useAgentTasks(agentId, { pollMs: DM_POLL_MS }).view;
}

/**
 * The task mark's glyph on Android: drawn a point larger than its size, so it is an icon button's 24-point icon, as the
 * computer's beside it is.
 */
const BAR_MARK = 23;

/**
 * An agent's tasks in its DM's header (ADR 0128), beside its computer: the clock in ink while it works (the pill's
 * face, in its aura, says it works: ADR 0084 §26), the waiting mark while it only waits on you, and how many tasks it
 * has, with how many wait on you when some also work. A tap opens the agent's tasks, pushed, the way a thread opens.
 * Only a pane's bar shows it (ADR 0212; elsewhere the tasks are a row of "…"'s menu): on Android one of the bar's icon
 * buttons, the mark as its icon and the count in Material 3's badge on it (`BadgedBarButton`); how many wait on you is
 * said with its name.
 */
export function AgentTasksButton({
  agentId,
  view,
  onPress,
}: {
  agentId: string;
  view: AgentTaskView;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const c = useColors();
  const { scheme } = useTheme();
  const dir = useDirectory();
  const badge = tasksBadge(view);
  const name = dir.nameOf({ type: "agent", id: agentId }) || t("channel.unknownAgent");
  const waiting = view.waiting > 0 ? t("taskManager.waiting", { count: view.waiting }) : null;
  const label = [t("taskManager.strip.tasks", { name, count: badge.count }), waiting].filter(Boolean).join(", ");
  if (Platform.OS === "android")
    return (
      <BadgedBarButton count={badge.count}>
        <IconButton
          icon="clock"
          // While it works, in Material's icon color (OnSurfaceVariant) as the bar's other icons (`IconButton`).
          mark={<TaskMark state={badge.mark} size={BAR_MARK} tone={scheme === "dark" ? c.ink2 : c.muted} />}
          label={label}
          onPress={onPress}
        />
      </BadgedBarButton>
    );
  return (
    <PressScale
      to={0.9}
      // PressScale's own light haptic is the press's one buzz.
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={styles.button}
    >
      <View style={styles.row}>
        <TaskMark state={badge.mark} size={13} />
        <Count value={badge.count} size={15} color={c.ink2} />
        {badge.waiting !== null ? (
          <>
            <View style={styles.gap} />
            <Icon name="wait" size={12} color={c.amber} />
            <Count value={badge.waiting} size={15} color={c.amber} />
          </>
        ) : null}
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  // As tall and round as the bar's other buttons.
  button: { height: 40, borderRadius: 20 },
  row: { flexGrow: 1, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10 },
  gap: { width: 4 },
});
