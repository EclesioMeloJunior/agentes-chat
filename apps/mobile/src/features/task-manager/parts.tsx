import { type ManagedTask, useContinueTasks } from "@agenteschat/client";
import {
  type TaskWaitGroup,
  taskTime,
  taskWaitGroups,
  taskWaitGroupText,
  waitsOnYou,
} from "@agenteschat/client/lib/task-manager";
import type { AgentColorName } from "@agenteschat/ui/agent/engine";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { Button, Icon, LineIcon, PixelStop, PixelStopped, Text, useReducedMotion } from "@/ui";
import { useFailed } from "../routines/hooks";
import { useColors, useDirectory, useOrgId } from "../shared/hooks";
import { agentLook } from "../shared/logic";
import { isHeld, type RowState, taskStateWords } from "./logic";

/**
 * The pieces the task manager's list, a task's screen and an agent's tasks share (ADR 0128): a task's mark and state,
 * and its "Parar".
 */

/** A task mark's glyph; its box is 4 pt wider, so a clock's corners aren't cut. */
const MARK = 12;

/**
 * A task's mark: the clock in ink while it works (the agent's face beside it, in its aura, says it works: ADR 0084
 * §26), the waiting mark (amber: it waits on you), the faint clock while queued, held or waiting on someone else
 * (`yours` false), stopping.
 */
export function TaskMark({
  state,
  size = MARK,
  tone,
  yours = true,
}: {
  state: RowState;
  size?: number;
  tone?: string;
  yours?: boolean;
}) {
  const c = useColors();
  return (
    <View style={[styles.mark, { width: size + 4, height: size + 4 }]}>
      {state === "working" ? (
        <Icon name="clock" size={size + 1} color={tone ?? c.ink2} />
      ) : state === "stopping" ? (
        <PixelStopped size={size} />
      ) : state === "queued" || isHeld(state) || !yours ? (
        <Icon name="clock" size={size + 1} color={c.faint} />
      ) : (
        <Icon name="wait" size={size + 1} color={c.amber} />
      )}
    </View>
  );
}

/** The agent's color, for its orbit. */
export function useAgentColor(agentId: string): AgentColorName {
  return agentLook(useDirectory().anyAgent(agentId)).color;
}

/**
 * "Trabalhando · 6:12", "Quer seu ok · 18 min" (amber: it waits on you; someone else's ok stays ink), "Parando…"
 * under the agent's name on a task's screen; a wait wraps whole, its mark on its first line's capitals, with what comes
 * next under it ("Volta sáb às 18:00", or when it should start in the computer's line). `said`: the words in place of
 * the state's own (what it asks of you, which its screen's request says next, so nothing more goes under them).
 */
export function StateLine({
  task,
  state,
  now,
  said,
}: {
  task: ManagedTask;
  state: RowState;
  now: number;
  said?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const c = useColors();
  const waits = (state === "ok" || state === "answer") && waitsOnYou(task);
  const own = taskStateWords(t, i18n.language, task, state, now);
  const words = said ? { state: said, next: null } : own;
  const line = (
    <View style={styles.first}>
      {/* At work, the agent's face over it wears its aura (ADR 0084 §26): the words alone say what it does. */}
      {state === "working" ? null : (
        <LineIcon variant="small" size={MARK + 4} mark>
          <TaskMark state={state} yours={waits} />
        </LineIcon>
      )}
      <Text variant="small" style={[styles.shrink, { color: waits ? c.amber : c.ink2 }]}>
        {words.state}
        {state === "stopping" ? null : (
          <Text variant="small" tone="faint" style={styles.num}>
            {` · ${taskTime(t, task, now)}`}
          </Text>
        )}
      </Text>
    </View>
  );
  if (!words.next) return line;
  return (
    <View style={styles.stack}>
      {line}
      <Text variant="footnote" tone="faint" style={styles.starts}>
        {words.next}
      </Text>
    </View>
  );
}

/** The lines over several tasks waiting on the same limit. */
export function WaitLines({ tasks, now }: { tasks: ManagedTask[]; now: number }) {
  return taskWaitGroups(tasks).map((group) => <WaitLine key={group.key} group={group} now={now} />);
}

/**
 * Why they wait, once, and Continuar agora on a pause for who may press it (the pause card's rule): nobody else sees
 * the button.
 */
function WaitLine({ group, now }: { group: TaskWaitGroup; now: number }) {
  const { t, i18n } = useTranslation();
  const orgId = useOrgId();
  const failed = useFailed();
  const go = useContinueTasks(orgId);
  return (
    <View style={styles.waitLine}>
      <Text variant="subhead" tone="muted">
        {taskWaitGroupText(t, i18n.language, group, now)}
      </Text>
      {group.continuable.length > 0 ? (
        <Button
          variant="primary"
          size="sm"
          label={t("usageCard.continue")}
          loading={go.isPending}
          onPress={() => go.mutate(group.continuable, { onError: failed })}
        />
      ) : null}
    </View>
  );
}

/**
 * A task's "Parar": one tap, nothing asked (what it did stays, and the agent is told); a spinner while it stops.
 * `compact`: only the stop square on a round plate (the agent's list, where the word crowds the title).
 */
export function StopButton({
  label,
  stopping,
  onPress,
  compact = false,
}: {
  label: string;
  stopping: boolean;
  onPress: () => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const c = useColors();
  const reduced = useReducedMotion();
  // The spinner fades in over the button it stands in for, rather than popping.
  if (stopping)
    return (
      <Animated.View
        entering={reduced ? undefined : FadeIn.duration(160)}
        style={compact ? styles.stoppingCompact : styles.stopping}
        accessible
        accessibilityLabel={t("taskManager.state.stopping")}
      >
        <ActivityIndicator size="small" color={c.muted} />
      </Animated.View>
    );
  if (compact)
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={8}
        style={({ pressed }) => [styles.stopCompact, { backgroundColor: c.plate }, pressed && styles.pressed]}
      >
        <PixelStop size={10} color={c.ink} moving={false} />
      </Pressable>
    );
  return (
    <Button
      variant="secondary"
      size="sm"
      label={label}
      leading={(color) => <PixelStop size={10} color={color} moving={false} />}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  mark: { alignItems: "center", justifyContent: "center", flexShrink: 0 },
  // The mark on the words' first line however many they take (`LineIcon`).
  first: { flexDirection: "row", alignItems: "flex-start", gap: 6, minWidth: 0 },
  shrink: { flexShrink: 1 },
  num: { fontVariant: ["tabular-nums"], flexShrink: 0 },
  stack: { gap: 2, minWidth: 0 },
  // Under the state's words: past its mark's box and the row's gap.
  starts: { marginLeft: MARK + 4 + 6 },
  // Said once over the tasks it holds: a line on the 16 margin, never a plate.
  waitLine: { gap: 8, alignItems: "flex-start", paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12 },
  // As tall as the button it stands in for, so the row doesn't move.
  stopping: { minWidth: 36, height: 36, alignItems: "center", justifyContent: "center" },
  stopCompact: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  stoppingCompact: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.6 },
});
