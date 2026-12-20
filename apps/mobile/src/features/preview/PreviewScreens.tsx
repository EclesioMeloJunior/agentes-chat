import { ApiProvider } from "@agenteschat/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import type Animated from "react-native-reanimated";
import { type AnimatedRef, useScrollOffset } from "react-native-reanimated";
import { WorkspaceRowData } from "@/features/chat/row-data";
import { Greeting, GreetingSky } from "@/features/chats/Greeting";
import { TeamPeek } from "@/features/chats/TeamPeek";
import { TEAM_PEEK_MAX } from "@/features/chats/team-peek";
import { type DockPlace, SECTION_TITLE, type SheetSection } from "@/features/dock/logic";
import { SectionRoot } from "@/features/dock/SectionBar";
import { SheetRoot } from "@/features/dock/SectionSheet";
import { usePullRefresh } from "@/features/shared/hooks";
import { PushedLargeTitle } from "@/features/shared/PushedLargeTitle";
import { GroupedList, GroupedRow, LargeTitleScreen, SCREEN_X, Text } from "@/ui";
import { useTheme } from "@/ui/theme";
import { meStandInCache, STAND_IN_AGENT_IDS, silentApi } from "./me-stand-in";
import { stage } from "./stage";

/** The preview's rows have nothing to read again: a pull ends as soon as it starts. */
const NOTHING_TO_READ = () => Promise.resolve();

/** Measuring builds only: a screen pushed inside the preview's section sheet (`app/preview/(dock)/(sheet)/agent`). */
export const PREVIEW_PUSHED = "/preview/agent";

/** Rows that stand for a list, the last saying it is the last. */
function StandInRows({ title, count }: { title: string; count: number }) {
  const { colors } = useTheme();
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows that stand for a list, in order
        <View key={i} style={styles.row}>
          <View style={[styles.face, { backgroundColor: colors.plate }]} />
          <View style={styles.words}>
            <Text variant="body">{i === count - 1 ? `${title}: a última linha` : `${title} ${i + 1}`}</Text>
            <Text variant="subhead" tone="muted">
              Linha {i + 1} de {count}
            </Text>
          </View>
        </View>
      ))}
    </>
  );
}

/**
 * Measuring builds only: a tab root of the preview, the real large-title screen over rows that stand for a list, so
 * the bar at the tabs' foot is seen over what it really stands over and the room the lists keep for it can be read
 * (the last row says it is the last). Its list is built as the app's roots' are: each hands it a pull, which on iOS puts
 * the refresh control in the scroll view beside the content, as the toolbar's search finds it there in the app.
 */
export function PreviewRows({
  title,
  count,
  lead = false,
  section,
}: {
  title: string;
  count: number;
  lead?: boolean;
  section: DockPlace;
}) {
  const pull = usePullRefresh(NOTHING_TO_READ);
  const screen = (
    <LargeTitleScreen
      title={title}
      pull={pull}
      {...(lead
        ? {
            // As Chats with its rows: the title drawn in the content over the workspace's sky, the place under it
            // for the right hand's field (empty here, as before one is pinned), its scroll view handed over, and its
            // team past the end.
            drawnTitle: true,
            backdrop: <GreetingSky />,
            below: <Greeting />,
            pastEnd: (scroll) => {
              stage.scroll = scroll as never;
              return <PreviewTeam scroll={scroll} />;
            },
          }
        : {})}
    >
      <StandInRows title={title} count={count} />
    </LargeTitleScreen>
  );
  return stage.v === "toolbar" ? <SectionRoot section={section}>{screen}</SectionRoot> : screen;
}

/** Who stands past Chats' end in the preview: the stand-in agents, as many as the row holds. */
const TEAM = STAND_IN_AGENT_IDS.slice(0, TEAM_PEEK_MAX).join(" ");

/**
 * Measuring builds only: the team past Chats' end (`TeamPeek`, the app's own), in the stand-in agents' looks (a
 * cache of its own and an API that never answers, as You's preview). It gives the walk a pull past the list's end
 * (`stage.pullPastEnd`): the list held as a finger holds it (`stage.hold`) and set that far past where it ends, which
 * UIKit keeps (under the iPhone's toolbar the list may be scrolled past its content; elsewhere it stops at its end).
 */
function PreviewTeam({ scroll }: { scroll: AnimatedRef<Animated.ScrollView> }) {
  const [cache] = useState(meStandInCache);
  const [api] = useState(silentApi);
  useEffect(() => () => cache.clear(), [cache]);
  // Where the list stands, from its own scroll events: once the walk has taken it to its end, its end.
  const offset = useScrollOffset(scroll);
  useEffect(() => {
    const pullPastEnd = (by: number) => {
      stage.hold?.(true);
      scroll.current?.scrollTo({ y: offset.get() + by, animated: false });
    };
    stage.pullPastEnd = pullPastEnd;
    return () => {
      if (stage.pullPastEnd === pullPastEnd) stage.pullPastEnd = null;
    };
  }, [scroll, offset]);
  return (
    <QueryClientProvider client={cache}>
      <ApiProvider client={api}>
        <WorkspaceRowData>
          <TeamPeek scroll={scroll} agents={TEAM} />
        </WorkspaceRowData>
      </ApiProvider>
    </QueryClientProvider>
  );
}

/** Measuring builds only: the preview's search tab: its title, the toolbar's search in its list (`SectionRoot`). */
export function PreviewSearch() {
  const screen = <LargeTitleScreen title="Buscar" />;
  return stage.v === "toolbar" ? <SectionRoot section="search">{screen}</SectionRoot> : screen;
}

/** How many stand-in rows each section's sheet lists, as its tab root does. */
const SECTION_ROWS: Record<SheetSection, number> = {
  drive: 6,
  agents: 30,
  activity: 12,
  members: 10,
  connectors: 14,
  store: 14,
};

/**
 * Measuring builds only: a section's first screen in its sheet, as the app's (`section/[name]`): its tab root's
 * large-title screen (Apps' and the app store's grouped one) over stand-in rows, with no toolbar, the sheet's close leading its bar
 * (`SheetRoot`).
 */
export function PreviewSection({ name }: { name: SheetSection }) {
  const { t } = useTranslation();
  const title = t(SECTION_TITLE[name]);
  return (
    <SheetRoot>
      {name === "connectors" || name === "store" ? (
        <PushedLargeTitle
          title={title}
          grouped
          actions={[{ icon: "plus", sf: "plus", label: "Adicionar", onPress: () => {} }]}
        >
          <GroupedList>
            {Array.from({ length: SECTION_ROWS[name] }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows that stand for a list, in order
              <GroupedRow key={i} icon="plug" label={`Serviço ${i + 1}`} chevron onPress={() => {}} />
            ))}
          </GroupedList>
        </PushedLargeTitle>
      ) : (
        <LargeTitleScreen title={title}>
          <StandInRows title={title} count={SECTION_ROWS[name]} />
        </LargeTitleScreen>
      )}
    </SheetRoot>
  );
}

/** Measuring builds only: a screen pushed inside a section sheet (an agent's page): the system's back in its bar. */
export function PreviewPushed() {
  return (
    <PushedLargeTitle title="Agente 1">
      <StandInRows title="Agente 1" count={8} />
    </PushedLargeTitle>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: SCREEN_X, paddingVertical: 10 },
  face: { width: 44, height: 44, borderRadius: 12 },
  words: { flex: 1, gap: 2 },
});
