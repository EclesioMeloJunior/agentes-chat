import { useGlobalSearchParams } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { useMemo } from "react";
import { Text as RNText, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PEEK_AT } from "@/features/chat/peek";
import { DockBase, DockCounts } from "@/features/dock/SectionBar";
import { openSectionSheet } from "@/features/dock/SectionSheet";
import { PREVIEW_PUSHED } from "@/features/preview/PreviewScreens";
import { stage } from "@/features/preview/stage";
import { type TourStep, useTour } from "@/features/preview/tour";
import { SystemTabBar } from "@/features/tabs/SystemTabBar";
import { PERF_BENCH } from "@/lib/perf-bench";
import { PreviewOrg } from "@/providers/org";
import { LandOn, router } from "@/ui/navigation";
import { useTheme } from "@/ui/theme";

/** The system's bar as iOS draws a search tab, to compare with: the tabs with the system's symbols. */
const SYSTEM = [
  { name: "(chats)", label: "Conversas", sf: "bubble.left", on: "bubble.left.fill" },
  { name: "drive", label: "Drive", sf: "folder", on: "folder.fill" },
  { name: "agents", label: "Agentes", sf: "person.2", on: "person.2.fill" },
  { name: "activity", label: "Caixa", sf: "tray", on: "tray.fill" },
  { name: "search", label: "Buscar", sf: "magnifyingglass", on: "magnifyingglass" },
] as const;

/** The counts the toolbar's menu and the tab bar's badges say, in the preview. */
const COUNTS = { chats: 3, waiting: 2 };

/** How far past its end the peek's walk holds Chats: past the line where the last face of the team is up. */
const TEAM_UP = PEEK_AT + 24;
/** How long each step of the peek's walk stays (`TOURS.peek`). */
const PEEK_STEP_MS = 20000;

/** Where the preview's tabs and their sheets stand (`DockBase`). */
const BASE = "/preview";

/**
 * The toolbar's menu row for `name` pressed (`openSectionSheet`, what the row runs), after the sheet up is closed: its
 * first screen's close does what `back` does. The new sheet waits for the old one to be gone.
 */
const nextSheet = (name: Parameters<typeof openSectionSheet>[0]) => {
  router.back();
  openSectionSheet(name, BASE);
};

/** How long a sheet of the close walk rests: a picture on the slowest runner took up to ten seconds to land. */
const SHEET_REST = 14000;

/**
 * The walks, by the link's `tour`. Each step is said in the device log once done (`[perf] previewStep "<name>"`): the
 * script that takes the pictures waits for it, lets the screen settle and takes one.
 */
const TOURS: Record<string, TourStep[]> = {
  // The tab bar: at rest, on another tab, at a list's end, and in its search.
  system: [
    { name: "tabs", ms: 3200 },
    { name: "tabs-drive", ms: 3200, run: () => router.navigate("/preview/drive" as never) },
    { name: "tabs-chats", ms: 3200, run: () => router.navigate("/preview" as never) },
    { name: "tabs-end", ms: 3200, run: () => stage.scroll?.current?.scrollToEnd({ animated: true }) },
    { name: "search", ms: 5000, run: () => router.navigate("/preview/search" as never) },
    { name: "done", ms: 0 },
  ],
  // Chats' team past its end (`v=toolbar`: over the system's bottom toolbar): at rest, at the list's end, then held
  // pulled past it as a finger holds it, far enough that the whole team is up, and still held a step later. Each step
  // stays 20 s: on the iOS 26 runner a picture took longer than 9, and the next step came before it.
  peek: [
    { name: "peek-rest", ms: PEEK_STEP_MS },
    { name: "peek-end", ms: PEEK_STEP_MS, run: () => stage.scroll?.current?.scrollToEnd({ animated: false }) },
    { name: "peek-pulled", ms: PEEK_STEP_MS, run: () => stage.pullPastEnd?.(TEAM_UP) },
    { name: "peek-held", ms: PEEK_STEP_MS },
    { name: "done", ms: 0 },
  ],
  // The sheets' close and back side by side: "New" at its two thirds (its bar drawn by the kit, `SheetBar`), Inbox's
  // sheet (the system's own bar: its close), a screen pushed inside it (the system's back), the same section at New's
  // height (the system's close in a sheet that stands in from the screen's sides), and "Share". Each rests
  // long enough for its picture on a busy runner; a sheet closes before the next opens, quietly (no picture of that).
  close: [
    { name: "cl-new", ms: SHEET_REST, run: () => router.push("/preview/new" as never) },
    { name: "cl-new-closed", ms: 1500, run: () => router.back(), quiet: true },
    { name: "cl-inbox", ms: SHEET_REST, run: () => openSectionSheet("activity", BASE) },
    { name: "cl-pushed", ms: SHEET_REST, run: () => router.push(PREVIEW_PUSHED as never) },
    { name: "cl-pushed-back", ms: 1200, run: () => router.back(), quiet: true },
    { name: "cl-inbox-closed", ms: 1500, run: () => router.back(), quiet: true },
    { name: "cl-mid", ms: SHEET_REST, run: () => router.push("/preview/mid" as never) },
    { name: "cl-mid-closed", ms: 1500, run: () => router.back(), quiet: true },
    { name: "cl-share", ms: SHEET_REST, run: () => router.push("/preview/share" as never) },
    { name: "done", ms: 0 },
  ],
  // The system's bottom toolbar (`v=toolbar`): a section's hidden tab reached by a link (Chats, its sheet over it),
  // the search open (the top bar its own: its title and its close), typed in and left by that close; a list's end,
  // the search open over it and the list back at its end once the search is left; then the menu's places, each in
  // its sheet over Chats (a screen pushed inside one, and back), and the search's own page. The menu itself has no
  // picture: nothing opens a bar button's menu but a finger.
  toolbar: [
    { name: "tb-chats", ms: 3600 },
    { name: "tb-drive", ms: 4200, run: () => router.navigate("/preview/drive" as never) },
    { name: "tb-agents", ms: 4200, run: () => router.navigate("/preview/agents" as never) },
    { name: "tb-chats-again", ms: 3600, run: () => router.navigate("/preview" as never) },
    { name: "tb-search", ms: 4200, run: () => stage.search?.focus() },
    { name: "tb-typed", ms: 4200, run: () => stage.search?.type("relatório de vendas") },
    { name: "tb-left", ms: 3600, run: () => stage.search?.cancel() },
    { name: "tb-chats-end", ms: 3600, run: () => stage.scroll?.current?.scrollToEnd({ animated: false }) },
    { name: "tb-search-end", ms: 4200, run: () => stage.search?.focus() },
    { name: "tb-left-end", ms: 3600, run: () => stage.search?.cancel() },
    { name: "tb-sheet-drive", ms: 4200, run: () => openSectionSheet("drive", BASE) },
    { name: "tb-sheet-agents", ms: 4200, run: () => nextSheet("agents") },
    { name: "tb-sheet-pushed", ms: 4200, run: () => router.push(PREVIEW_PUSHED as never) },
    { name: "tb-sheet-root", ms: 3600, run: () => router.back() },
    { name: "tb-sheet-activity", ms: 4200, run: () => nextSheet("activity") },
    { name: "tb-sheet-connectors", ms: 4200, run: () => nextSheet("connectors") },
    { name: "tb-sheet-closed", ms: 3600, run: () => router.back() },
    { name: "tb-search-page", ms: 4200, run: () => router.navigate("/preview/search" as never) },
    { name: "done", ms: 0 },
  ],
};

/** When a walk starts: the close walk waits for a slow runner's script to be watching before its first sheet. */
const START: Record<string, number> = { close: 5000 };

/** The link's choices, kept from the first screen: moving between the preview's tabs drops them from the route. */
let asked: { tour: string; v: string } | null = null;

/**
 * Measuring builds only (the Simulator and emulator builds of CI: `PERF_BENCH`): tabs that stand for the app's, opened
 * with nobody at the screen (`agenteschat://preview?tour=toolbar&v=toolbar`) and walked by a script, so the bars are
 * looked at on a real system before a build reaches anyone: `v=toolbar` the system's bottom toolbar of the iPhone
 * (`SectionBar`) and the sections' sheets over the tabs (`../_layout`), `v=app` the app's own system tab bar, `v=sys` /
 * `v=sys27` the system's tab bar with its search tab as iOS 26 and iOS 27 draw it. A store build has none of this: the
 * route leaves for the app's start.
 */
export default function PreviewTabs() {
  return PERF_BENCH ? <Preview /> : <LandOn href="/" />;
}

function Preview() {
  const { colors } = useTheme();
  const safe = useSafeAreaInsets();
  const params = useGlobalSearchParams<{ tour?: string; v?: string }>();
  if (!asked && (params.tour || params.v)) {
    asked = { tour: params.tour ?? "system", v: params.v ?? "app" };
    stage.v = asked.v;
  }
  const step = useTour(TOURS[asked?.tour ?? "system"] ?? TOURS.system ?? [], START[asked?.tour ?? ""]);
  const content = useMemo(() => ({ backgroundColor: colors.bg }), [colors.bg]);
  const v = asked?.v ?? "app";
  const note = (
    <View pointerEvents="none" style={[styles.note, { top: safe.top + 2 }]}>
      <RNText allowFontScaling={false} style={styles.words}>
        {v} · {step}
      </RNText>
    </View>
  );

  // The system's bottom toolbar at each root's foot, the system's tabs holding them with their bar hidden.
  if (v === "toolbar")
    return (
      <PreviewOrg>
        <DockCounts.Provider value={COUNTS}>
          <DockBase.Provider value={BASE}>
            <SystemTabBar chats={COUNTS.chats} waiting={COUNTS.waiting} along={false} hidden />
            {note}
          </DockBase.Provider>
        </DockCounts.Provider>
      </PreviewOrg>
    );
  // The system's tab bar with its search tab, as iOS 26 (`sys`) and iOS 27 (`sys27`) draw it.
  if (v === "sys" || v === "sys27")
    return (
      <>
        <NativeTabs
          tintColor={colors.ink}
          backgroundColor={colors.bg}
          labelVisibilityMode="labeled"
          minimizeBehavior="onScrollDown"
        >
          {SYSTEM.map((tab) => (
            <NativeTabs.Trigger
              key={tab.name}
              name={tab.name}
              contentStyle={content}
              {...(tab.name === "search"
                ? {
                    role: "search" as const,
                    ...(v === "sys27"
                      ? {
                          unstable_nativeProps: {
                            ios: { role: "search", automaticallyActivatesSearch: true },
                          } as never,
                        }
                      : {}),
                  }
                : {})}
            >
              <NativeTabs.Trigger.Icon sf={{ default: tab.sf, selected: tab.on }} />
              <NativeTabs.Trigger.Label>{tab.label}</NativeTabs.Trigger.Label>
              {tab.name === "activity" ? <NativeTabs.Trigger.Badge>2</NativeTabs.Trigger.Badge> : null}
            </NativeTabs.Trigger>
          ))}
        </NativeTabs>
        {note}
      </>
    );
  // The app's own system tab bar (Material's navigation bar on Android).
  return (
    <>
      <SystemTabBar chats={COUNTS.chats} waiting={COUNTS.waiting} along={false} />
      {note}
    </>
  );
}

const styles = StyleSheet.create({
  note: { position: "absolute", left: 60, right: 60, alignItems: "center" },
  words: { fontSize: 9, color: "#000000", backgroundColor: "#ffe14d", paddingHorizontal: 4 },
});
