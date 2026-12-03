import { useMarkAllThreadsRead } from "@agenteschat/client";
import { errorText } from "@agenteschat/client/lib/errors";
import { useTranslation } from "react-i18next";
import { RefreshControl } from "react-native";
import { STORED } from "@/lib/storage";
import { Button, SkeletonList, useToast } from "@/ui";
import { router } from "@/ui/navigation";
import { LoadFailed } from "../shared/FirstUse";
import { useOrgId, usePullRefresh } from "../shared/hooks";
import { PushedLargeTitle } from "../shared/PushedLargeTitle";
import { TeamSkyEmpty } from "../shared/TeamSkyEmpty";
import { ConversationItem } from "./ConversationRowView";
import { CollapsibleSection, useCollapsedSections } from "./HomeSection";
import { THREAD_SECTIONS, threadRows, threadSections, unreadThreadCount } from "./logic";
import { useConversationRows, useRowFacts } from "./useRows";

/** Rows whose agent moves (a long list stays light). */
const LIVE_ROWS = 8;

/**
 * Threads: threads and missions, a screen pushed over the tabs (`/conversations/threads`) from You › Work or a link to
 * them, in a team's workspace and a personal one alike; the tab bar has the Drive in their place (ADR 0035, addendum of
 * 2026-11-29). Under the native large title with the back button in its bar, the sections Missões and
 * Threads (collapsible, remembered) in Conversas' rows, each with its faint line ("Missão · #produto") over the name
 * and its state as words (amber for what waits on you, the orbit for who works); what is closed sits at the end of its
 * section. What waits on you is in Caixa, not repeated here. Loading: rows of its own shape. Empty: the sky with the
 * team, and the way to the conversations. One pane on every screen: a row pushes its thread or mission, on a large
 * screen too (ADR 0212), where the list keeps to the readable column. With replies unread, the bar's "Marcar tudo como
 * lido" reads every thread the count counts.
 */
export function ThreadsScreen() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const markAllRead = useMarkAllThreadsRead(useOrgId());
  // Rows kept while nothing in them changes, their words worked out once here: a row redraws only when its own did.
  const list = useConversationRows();
  const factsOf = useRowFacts();
  const { collapsed, toggle } = useCollapsedSections(STORED.threadsCollapsed, THREAD_SECTIONS);
  const rows = threadRows(list.rows);
  const sections = threadSections(rows);
  const pull = usePullRefresh(() => list.refetch());
  let live = 0;
  return (
    <PushedLargeTitle
      title={t("mobile.threads.title")}
      {...(unreadThreadCount(list.rows) > 0 || markAllRead.isPending
        ? {
            actions: [
              {
                icon: "checks" as const,
                sf: "checkmark.circle" as const,
                label: t("unreads.markAll"),
                disabled: markAllRead.isPending,
                onPress: () =>
                  markAllRead.mutate(undefined, {
                    onError: (error) => toast({ title: errorText(t, error, i18n.language), icon: "x" }),
                  }),
              },
            ],
          }
        : {})}
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
    >
      {list.loading ? (
        // The sections as they will stand (closed if closed, no count until known): nothing moves when rows land.
        <>
          <CollapsibleSection
            title={t("mobile.threads.section.missions")}
            collapsed={collapsed.includes("missions")}
            onToggle={() => toggle("missions")}
          >
            <SkeletonList rows={2} />
          </CollapsibleSection>
          <CollapsibleSection
            title={t("mobile.threads.section.threads")}
            collapsed={collapsed.includes("threads")}
            onToggle={() => toggle("threads")}
          >
            <SkeletonList rows={3} />
          </CollapsibleSection>
        </>
      ) : list.failed && rows.length === 0 ? (
        // Nothing kept to read: the list's error, with the way to ask again.
        <LoadFailed onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <TeamSkyEmpty
          title={t("mobile.empty.threads.title")}
          text={t("mobile.empty.threads.text")}
          action={
            <Button
              variant="secondary"
              size="sm"
              label={t("mobile.empty.threads.action")}
              onPress={() => router.navigate("/")}
            />
          }
        />
      ) : (
        sections.map((s) => {
          const off = collapsed.includes(s.key);
          return (
            <CollapsibleSection
              key={s.key}
              title={t(`mobile.threads.section.${s.key}`)}
              collapsed={off}
              onToggle={() => toggle(s.key)}
            >
              {s.rows.map((r, i) => (
                <ConversationItem
                  key={r.key}
                  row={r}
                  facts={factsOf(r)}
                  divider={i > 0}
                  live={!off && live++ < LIVE_ROWS}
                />
              ))}
            </CollapsibleSection>
          );
        })
      )}
    </PushedLargeTitle>
  );
}
