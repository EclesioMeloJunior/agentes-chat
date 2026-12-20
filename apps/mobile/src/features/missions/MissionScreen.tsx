import {
  ApiError,
  useMission,
  useMissionBrain,
  useMissionDecisions,
  useMissionReviews,
  useThreadInfo,
  useThreadTasks,
} from "@agenteschat/client";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig, LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ComputerIcon, ComputerPortrait, useComputerKind } from "@/computer/ComputerPortrait";
import {
  Button,
  CARD_PAD,
  Card,
  Chip,
  Count,
  EmptyState,
  Icon,
  PlanTrack,
  RefreshControl,
  SCREEN_X,
  Section,
  SkeletonList,
  Text,
  useReducedMotion,
} from "@/ui";
import { router } from "@/ui/navigation";
import { AiChoiceFields } from "../ai/AiChoice";
import { ThreadOptions } from "../chat/sheets";
import { chatHref } from "../links/logic";
import { AgentFace } from "../shared/Face";
import { LoadFailed } from "../shared/FirstUse";
import {
  useColors,
  useDirectory,
  useEdition,
  useNamesComputers,
  useNow,
  useOrgId,
  usePullRefresh,
  useWhen,
} from "../shared/hooks";
import { agentLook } from "../shared/logic";
import { MONO, PushedHeader, Tile } from "../shared/parts";
import { SheetHostProvider, useSheet } from "../shared/SheetHost";
import { DecisionCardView, ReviewCardView, SetupFailedCard } from "./cards";
import {
  hoursSince,
  liveSessions,
  missionComputerText,
  missionTrack,
  planProgress,
  planRows,
  sessionMinutes,
  takenDecisions,
  waitingCards,
} from "./logic";
import { PlanSteps } from "./PlanSteps";

/**
 * A mission (ADR 0029): "Missão" in the bar with its options (the thread's) as the system's bar button, the mission's
 * name as the page's heading, how far it got (the plan as pixel cells), its conversation, what waits on you, who works
 * on the computer now, the plan and the decisions taken. While it loads, the rows' shape; gone, it says so. Pulling
 * down asks for all of it again.
 */
export function MissionScreen({ id }: { id: string }) {
  return (
    <SheetHostProvider>
      <Mission id={id} />
    </SheetHostProvider>
  );
}

function Mission({ id }: { id: string }) {
  const { t } = useTranslation();
  const orgId = useOrgId();
  const dir = useDirectory();
  const c = useColors();
  const sheet = useSheet();
  const when = useWhen();
  const now = useNow(60_000);
  const insets = useSafeAreaInsets();
  const mission = useMission(orgId, id);
  const m = mission.data;
  const thread = useThreadInfo(orgId, m?.threadId);
  const tasks = useThreadTasks(orgId, m?.threadId);
  const reviews = useMissionReviews(orgId, id);
  const decisions = useMissionDecisions(orgId, id);
  const pull = usePullRefresh(() =>
    Promise.all([mission.refetch(), thread.refetch(), tasks.refetch(), reviews.refetch(), decisions.refetch()]),
  );
  const computer = useComputerKind(orgId, m?.machine?.id);
  const cloud = useEdition() === "cloud";
  const names = useNamesComputers();
  // What waits on you leaves as it is decided, a step's mark changes as it moves on, and the sections under them
  // slide into place; nothing moves with reduced motion.
  const reduced = useReducedMotion();
  const fade = reduced ? {} : { entering: FadeIn.duration(160), exiting: FadeOut.duration(120) };
  const layout = reduced ? undefined : LinearTransition.duration(220);

  if (!m) {
    const gone = mission.error instanceof ApiError && mission.error.status === 404;
    return (
      <View style={[styles.screen, { backgroundColor: c.grouped }]}>
        <PushedHeader title={t("mobile.mission.kind")} solid={false} grouped />
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.scroll}>
          {gone ? (
            <EmptyState size="page" icon="target" title={t("mobile.mission.notFound")} />
          ) : mission.isError ? (
            <LoadFailed onRetry={() => void mission.refetch()} />
          ) : (
            // Loading: the rows' own shape, never a spinner.
            <SkeletonList rows={3} />
          )}
        </ScrollView>
      </View>
    );
  }

  const agent = dir.agentById.get(m.agentId);
  const color = agentLook(agent).color;
  const progress = planProgress(m);
  const proposed = m.status === "proposed" ? (progress ? "ready" : "planning") : null;
  const hours = hoursSince(m.startedAt, now);
  const sessions = liveSessions(tasks.data, m.id);
  const waiting = m.canAct ? waitingCards(reviews.data, decisions.data) : { reviews: [], decisions: [] };
  const waitingN = waiting.reviews.length + waiting.decisions.length;
  const rows = planRows(m.plan.items);
  const taken = takenDecisions(decisions.data);
  const channelName = thread.data?.channelName ?? "";
  // ADR 0044: the mission's own copy of the project is prepared first.
  const live = m.status !== "done" && m.status !== "canceled";
  const preparing = live && m.worktreeState === "preparing";
  const setupFailed = live && m.worktreeState === "failed";
  const where = m.machine ? missionComputerText(t, m.machine, { cloud, names }) : null;

  const hasStatus = where || preparing || setupFailed || (!proposed && m.runningTasks > 0);
  const face = <AgentFace agentId={m.agentId} size={30} mode={m.status === "active" ? "run" : "idle"} />;

  return (
    <View style={[styles.screen, { backgroundColor: c.grouped }]}>
      {/* The kind in the bar, the mission's name as the page's heading under it (as a task's number and title). */}
      <PushedHeader
        title={t("mobile.mission.kind")}
        solid={false}
        grouped
        {...(thread.data
          ? {
              actions: [
                {
                  icon: "more" as const,
                  sf: "ellipsis" as const,
                  label: t("mobile.chat.options"),
                  onPress: () => {
                    const info = thread.data;
                    if (info) sheet.open(<ThreadOptions thread={info} mission={m} />);
                  },
                },
              ],
            }
          : {})}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 32 }]}
      >
        <View style={styles.head}>
          {/* Where it lives: the bar already says it is a mission. */}
          {channelName ? (
            <View style={styles.row}>
              <Icon name="target" size={15} color={c.muted} />
              <Text variant="small" tone="muted" style={[styles.bold, styles.shrink]}>
                {`#${channelName}`}
              </Text>
            </View>
          ) : null}
          <Text variant="display2" accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={1.4}>
            {m.title}
          </Text>
          <Text variant="body" tone="muted">
            {[
              agent ? t("mobile.mission.owner", { name: agent.name }) : null,
              m.startedAt ? t("mobile.mission.since", { when: when.short(m.startedAt) }) : null,
              hours !== null && hours > 0 ? t("mobile.mission.hours", { count: hours }) : null,
              // A proposed mission's state is its card's chip alone.
              m.status !== "active" && !proposed ? t(`mobile.mission.status.${m.status}`) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          {m.branch ? (
            <View style={[styles.row, styles.baseline]}>
              <Text style={[styles.mono, styles.shrink, { color: c.muted }]} numberOfLines={1}>
                {m.branch}
              </Text>
              {m.baseBranch ? (
                <Text variant="small" tone="muted">
                  {t("mobile.mission.base", { base: m.baseBranch })}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>

        {proposed || progress || hasStatus ? (
          <Card style={styles.progCard}>
            <View style={styles.prog}>
              {proposed ? (
                <View style={styles.progHead}>
                  <View style={styles.grow}>
                    <Chip
                      icon={proposed === "ready" ? "clock" : "doc"}
                      {...(proposed === "ready" && m.role === "owner" ? { tone: "wait" as const } : {})}
                      label={
                        proposed === "planning"
                          ? t("missions.link.status.planning")
                          : m.role === "owner"
                            ? t("missions.link.status.ready")
                            : t("missions.link.status.readyOther")
                      }
                    />
                  </View>
                  {face}
                </View>
              ) : progress ? (
                <>
                  <View style={styles.progHead}>
                    <Count value={progress.done} size={22} />
                    <Text variant="small" tone="muted" style={styles.grow}>
                      {t("mobile.mission.itemsDone", { total: progress.total })}
                    </Text>
                    {face}
                  </View>
                  <PlanTrack color={color} items={missionTrack(m)} />
                </>
              ) : null}
              {/* Its face over them wears its aura at work (ADR 0084 §26): the chips say what goes on in words. */}
              {hasStatus ? (
                <View style={styles.chips}>
                  {progress || proposed ? null : face}
                  {where ? (
                    <Chip leading={<ComputerIcon kind={computer} size={13} color={c.muted} />} label={where} />
                  ) : null}
                  {preparing ? <Chip label={t("mobile.mission.setup.preparing")} /> : null}
                  {setupFailed ? <Chip icon="flag" label={t("mobile.mission.setup.failedShort")} /> : null}
                  {!preparing && !proposed && m.runningTasks > 0 ? (
                    <Chip label={t("mobile.mission.running", { count: m.runningTasks })} />
                  ) : null}
                </View>
              ) : null}
            </View>
          </Card>
        ) : null}

        <View style={styles.btn}>
          <Button
            variant="primary"
            wide
            icon="chat"
            label={t("mobile.mission.conversation")}
            onPress={() => router.push(chatHref(m.channelId, m.threadId))}
          />
        </View>

        {setupFailed ? (
          <View style={styles.setup}>
            <SetupFailedCard
              missionId={m.id}
              error={m.worktreeError ?? ""}
              {...(m.worktreeFailReason === "branch_missing" ? { lostBranch: m.branch ?? null } : {})}
            />
          </View>
        ) : null}

        <LayoutAnimationConfig skipEntering>
          {waitingN > 0 ? (
            <Animated.View {...fade} layout={layout}>
              <Section title={t("mobile.home.waiting")} count={waitingN}>
                <View style={styles.stack}>
                  {waiting.reviews.map((r) => (
                    <Animated.View key={r.id} {...fade} layout={layout}>
                      <ReviewCardView review={r} mission={m} />
                    </Animated.View>
                  ))}
                  {waiting.decisions.map((d) => (
                    <Animated.View key={d.id} {...fade} layout={layout}>
                      <DecisionCardView decision={d} mission={m} />
                    </Animated.View>
                  ))}
                </View>
              </Section>
            </Animated.View>
          ) : null}
        </LayoutAnimationConfig>

        {sessions.length > 0 ? (
          <Section title={t("mobile.mission.onComputer")}>
            <Card>
              {sessions.map((s, i) => (
                <View
                  key={s.id}
                  style={[styles.sess, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}
                >
                  <View style={styles.portrait}>
                    <ComputerPortrait kind={computer} state={m.machine?.online === false ? "offline" : "online"} />
                  </View>
                  <View style={styles.grow}>
                    <Text variant="body" style={styles.bold} numberOfLines={2}>
                      {s.mode === "setup" ? t("mobile.mission.setupTitle") : s.title}
                      {s.mode === "read" ? (
                        <Text variant="small" tone="faint">
                          {` · ${t("mobile.mission.readOnly")}`}
                        </Text>
                      ) : null}
                    </Text>
                    {s.lastLine ? (
                      <View style={styles.row}>
                        <Text variant="small" tone="muted" numberOfLines={1} style={styles.shrink}>
                          {s.lastLine}
                        </Text>
                        <View style={[styles.caret, { backgroundColor: c.agent }]} />
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.meta}>
                    <Text variant="caption" tone="faint">
                      {s.status === "queued"
                        ? t("mobile.mission.queued")
                        : t("mobile.mission.minutes", { count: sessionMinutes(s, now) })}
                    </Text>
                    {s.branch ? (
                      <Text style={[styles.mono, { color: c.faint }]} numberOfLines={1}>
                        {s.branch}
                      </Text>
                    ) : null}
                  </View>
                </View>
              ))}
            </Card>
          </Section>
        ) : null}

        {rows.length > 0 ? (
          <Section title={t("mobile.mission.plan.section")} count={rows.length}>
            <Card>
              <PlanSteps items={rows} agentId={m.agentId} />
            </Card>
          </Section>
        ) : null}

        <MissionAi missionId={id} />

        {taken.length > 0 ? (
          <Section title={t("mobile.mission.decisions")} count={taken.length}>
            <Card>
              {taken.map((d, i) => (
                <View
                  key={d.id}
                  style={[styles.dec, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}
                >
                  <Tile icon="flag" />
                  <View style={styles.grow}>
                    <Text variant="body" style={styles.decText}>
                      {d.chosen}
                    </Text>
                    <Text variant="small" tone="muted">
                      {[d.question, d.chosenAt ? when.short(d.chosenAt) : null].filter(Boolean).join(" · ")}
                    </Text>
                  </View>
                </View>
              ))}
            </Card>
          </Section>
        ) : null}
      </ScrollView>
    </View>
  );
}

/**
 * The mission's AI (the web's mission settings, through the one choice): who does the work before Start, its model any
 * time while it is open. Shown to whoever may change it.
 */
function MissionAi({ missionId }: { missionId: string }) {
  const { t } = useTranslation();
  const orgId = useOrgId();
  const brain = useMissionBrain(orgId, missionId);
  if (!brain.data?.canSetModel) return null;
  return (
    <Section title={t("mobile.aiHub.missionAi")}>
      <AiChoiceFields target={{ kind: "mission", missionId }} lockAccount={!brain.data.canSetBrain} />
      {brain.data.canSetBrain ? null : (
        <Text variant="footnote" tone="muted" style={styles.aiNote}>
          {t("mobile.aiHub.missionLocked")}
        </Text>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  aiNote: { paddingHorizontal: 16, paddingTop: 6 },
  screen: { flex: 1 },
  scroll: { paddingTop: 4 },
  head: { paddingHorizontal: SCREEN_X, gap: 4 },
  progCard: { marginHorizontal: 16, marginTop: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  // Two sizes of text on one line: they share a baseline.
  baseline: { alignItems: "baseline" },
  title: { marginTop: 4 },
  bold: { fontWeight: "600" },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  prog: { padding: CARD_PAD, gap: 10 },
  progHead: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  chips: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 2 },
  // A column: the lone main action takes the page's width (in a row its `wide` stretched it only in height).
  btn: { paddingHorizontal: 16, marginTop: 16 },
  stack: { gap: 8 },
  setup: { paddingHorizontal: 16, marginTop: 8 },
  // The time on the title's first line (its baseline), never centered beside two lines; the portrait centered.
  sess: { flexDirection: "row", alignItems: "baseline", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  portrait: { alignSelf: "center" },
  caret: { width: 2, height: 12 },
  meta: { alignItems: "flex-end", gap: 4, maxWidth: 110 },
  mono: { fontFamily: MONO, fontSize: 12 },
  dec: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  decText: { fontWeight: "500" },
});
