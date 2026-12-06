import { type ApiClient, ApiProvider, keys } from "@agenteschat/client";
import { isAppLocale } from "@agenteschat/i18n/locale";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AskStore } from "@/features/chat/ask-store";
import { AskStoreProvider } from "@/features/chat/asks";
import { RowLookContext, useConversationLook } from "@/features/chat/look";
import { MessageRow } from "@/features/chat/MessageRow";
import { ConversationRowData, WorkspaceRowData } from "@/features/chat/row-data";
import {
  PREVIEW_AGENTS,
  PREVIEW_CARD,
  PREVIEW_CHANNELS,
  PREVIEW_DM,
  PREVIEW_LODI,
  PREVIEW_ME,
  PREVIEW_ME_ROW,
  PREVIEW_MEMBER,
  PREVIEW_MESSAGE,
  PREVIEW_MODELS,
  PREVIEW_ORG,
  PREVIEW_PREFS,
  PREVIEW_PROPOSALS,
  PREVIEW_WAITING,
} from "@/features/preview/team-week-states";
import { useTour } from "@/features/preview/tour";
import { agentLook } from "@/features/shared/logic";
import { PushedHeader } from "@/features/shared/parts";
import { SheetHostProvider } from "@/features/shared/SheetHost";
import { i18n, setLocale } from "@/providers/i18n";
import { PreviewOrg } from "@/providers/org";
import { useTheme } from "@/ui/theme";

/**
 * How long each part of the card stays in view: the pictures' script waits 1.5 s after a step, then takes one. On the
 * CI's Simulator it began reading the steps 9 to 20 s after the app started, and steps of 3 or 6 s from 2 or 4 s lost
 * one part of the card, or both: each step starts and lasts past that.
 */
const STEP_MS = 12_000;
/** When the walk starts: past the launch and the script's own start, so it reads the first step while it shows. */
const TOUR_FROM_MS = 25_000;
/** The conversation's own room under its last row (`ChatScreen`'s `LIST_END_AIR`). */
const END_AIR = 22;

/**
 * Measuring builds only: the right hand's weekly card ("Team week") in its DM with the person, drawn by the
 * conversation's own row (`MessageRow`, the message's words, the card inside) on a DM's look, over stand-in fixes of
 * stand-in agents (`team-week-states.ts`): one left out with a line from before the review wrote for people, one left
 * out with a long line, one applied. Nothing reaches the server: the screen has a cache of its own with the card's
 * proposals in it, and an API that never answers. The workspace is an owner's, so the card is an administrator's.
 *
 * It walks itself (`useTour`): the card's top, then its end, so the pictures of the rows before and after a change
 * compare one to one. `?lang=en` draws it in another of the app's languages (Portuguese by default: the stand-in
 * words are).
 */
export default function PreviewKitTeamWeek() {
  const params = useLocalSearchParams<{ lang?: string }>();
  const [cache] = useState(previewCache);
  const [api] = useState(silentApi);
  // The stand-in words' language unless the link asks for another, while the screen is up (each walk is a launch).
  const lang = params.lang ?? "pt-BR";
  useEffect(() => {
    const before = i18n.language;
    if (!isAppLocale(lang) || lang === before) return;
    setLocale(lang);
    return () => {
      if (isAppLocale(before)) setLocale(before);
    };
  }, [lang]);
  useEffect(() => () => cache.clear(), [cache]);
  return (
    <PreviewOrg org={PREVIEW_ORG}>
      <QueryClientProvider client={cache}>
        <ApiProvider client={api}>
          <WorkspaceRowData>
            <ConversationRowData channelId={PREVIEW_DM}>
              <SheetHostProvider>
                <Conversation />
              </SheetHostProvider>
            </ConversationRowData>
          </WorkspaceRowData>
        </ApiProvider>
      </QueryClientProvider>
    </PreviewOrg>
  );
}

/** The DM's one row, as its list lays it out: the bar's room on top and its air at the foot. */
function Conversation() {
  const { colors } = useTheme();
  const lodi = PREVIEW_AGENTS.find((a) => a.id === PREVIEW_LODI);
  const look = useConversationLook(true, agentLook(lodi).color, PREVIEW_DM);
  const headerHeight = useHeaderHeight();
  const safe = useSafeAreaInsets();
  const [asks] = useState(() => new AskStore());
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useTour(
    [
      { name: "team-week-top", ms: STEP_MS },
      { name: "team-week-end", ms: STEP_MS, run: () => scroll.current?.scrollToEnd({ animated: false }) },
      { name: "done", ms: 0 },
    ],
    TOUR_FROM_MS,
  );
  return (
    <AskStoreProvider store={asks}>
      <RowLookContext.Provider value={look}>
        <View style={[styles.fill, { backgroundColor: colors.bg }]}>
          <PushedHeader title={lodi?.name ?? ""} />
          <ScrollView
            ref={scroll}
            style={styles.fill}
            contentInsetAdjustmentBehavior="never"
            automaticallyAdjustContentInsets={false}
            contentContainerStyle={{ paddingTop: headerHeight + 8, paddingBottom: safe.bottom + END_AIR }}
          >
            {/* Read only: no first-time hint under the row, which a conversation shows once. */}
            <MessageRow message={PREVIEW_MESSAGE} grouped={false} meId={PREVIEW_ME} readOnly />
          </ScrollView>
        </View>
      </RowLookContext.Provider>
    </AskStoreProvider>
  );
}

/** The screen's own cache, holding the card's proposals and who they involve, never read again from the server. */
function previewCache(): QueryClient {
  const orgId = PREVIEW_ORG.id;
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY, refetchOnWindowFocus: false } },
  });
  cache.setQueryData(keys.me, PREVIEW_ME_ROW);
  cache.setQueryData(keys.agents(orgId), PREVIEW_AGENTS);
  cache.setQueryData(keys.formerAgents(orgId), []);
  cache.setQueryData(keys.members(orgId), [PREVIEW_MEMBER]);
  cache.setQueryData(keys.roles(orgId), { roles: [], areas: [], colors: [], icons: [] });
  cache.setQueryData(keys.machines(orgId), []);
  cache.setQueryData(keys.channels(orgId), PREVIEW_CHANNELS);
  cache.setQueryData(keys.consultations(orgId, PREVIEW_DM), []);
  cache.setQueryData(keys.approvals(orgId), []);
  cache.setQueryData(keys.waiting(orgId), PREVIEW_WAITING);
  cache.setQueryData(keys.teamWeek(orgId), PREVIEW_PREFS);
  cache.setQueryData(keys.models, PREVIEW_MODELS);
  cache.setQueryData(keys.cardProposals(orgId, PREVIEW_CARD.proposalIds), PREVIEW_PROPOSALS);
  return cache;
}

/** An API whose every call waits for good: what the cache doesn't hold stays as it is while loading. */
function silentApi(): ApiClient {
  const waits = () => new Promise<never>(() => {});
  const call: unknown = new Proxy(waits, {
    // Not a promise itself (`then`), nor a value to print: any other name is another call.
    get: (_target, key) => (typeof key === "symbol" || key === "then" ? undefined : call),
    apply: waits,
  });
  return call as ApiClient;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
