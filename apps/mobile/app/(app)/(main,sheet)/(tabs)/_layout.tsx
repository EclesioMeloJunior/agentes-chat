import { useArtifacts, useDriveFolders, useNotifications } from "@agenteschat/client";
import { useIsFocused } from "expo-router";
import { memo, useContext, useLayoutEffect, useMemo, useState } from "react";
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DOCK_HERE } from "@/features/dock/here";
import { DockCounts } from "@/features/dock/SectionBar";
import { DRIVE_TOP } from "@/features/drive/logic";
import { AfterLaunch } from "@/features/launch/after-launch";
import { useOrgId } from "@/features/shared/hooks";
import { useUnreadConversations, useWaitingCount } from "@/features/shared/queries";
import { ACCESSORY, SystemTabBar } from "@/features/tabs/SystemTabBar";
import { ALONG_OVER_TOOLBAR } from "@/features/work-along/logic";
import { AlongOverToolbar, AlongStrip, STRIP_HEIGHT, useHasWorkAlong } from "@/features/work-along/WorkAlong";
import { TabFoot } from "@/ui/LargeTitleScreen";
import { AndroidTabsShown } from "@/ui/navigation";
import { useToastAnchor } from "@/ui/Toast";
import { useWide } from "@/ui/TwoPane";

/**
 * What the bar shows besides its tabs: each badge's count (Conversas' unread conversations, what waits on you in
 * Caixa), and whether a work line goes along. Threads with something new count on their row in You › Work.
 */
interface BarState {
  chats: number;
  waiting: number;
  along: boolean;
}

const QUIET_BAR: BarState = { chats: 0, waiting: 0, along: false };

/**
 * Reads what the bar shows, in a leaf of its own that draws nothing. The lists behind it (conversations, runs) refresh
 * at every message and step: each refresh redraws this leaf alone, and the layout (and the system bar it configures)
 * only when a count or the line itself changes. Handed over before the frame is shown, so a badge never comes in a
 * frame late.
 */
const BarSources = memo(function BarSources({ onChange }: { onChange: (bar: BarState) => void }) {
  const chats = useUnreadConversations();
  const waiting = useWaitingCount();
  // Long work and what waits on you go with you across the tabs, the phone's Agora (iOS 26: the bar's accessory, the
  // system's glass; Android and older iOS: a strip over the bar, on the tab roots). "Esperando você" only where
  // something really waits on me (the home's strip and Atividade read the same list). The layout only knows whether
  // there is a line: the line reads its own words and clock, so its ticks never redraw the tab bar.
  const along = useHasWorkAlong();
  useLayoutEffect(() => onChange({ chats, waiting, along }), [onChange, chats, waiting, along]);
  return null;
});

/**
 * On the iPhone's toolbar, the lists the Drive and Inbox sheets open on, read once the app is in view (`AfterLaunch`)
 * in a leaf that draws nothing. Their tabs' roots read them when drawn after the launch, but they are not drawn there
 * (`useTabRootShown`): without this, each sheet waited for the network the first time it opened. The screens' own
 * hooks and keys: the Drive's top level (`DRIVE_TOP`) and its folders, and the Inbox's list as it opens (All). The
 * Agents sheet's list, and the requests the Inbox shows, come with the first screen's read (`useBoot`).
 */
const SectionListsAhead = memo(function SectionListsAhead() {
  const orgId = useOrgId();
  useArtifacts(orgId, DRIVE_TOP);
  useDriveFolders(orgId);
  useNotifications(orgId, "all");
  return null;
});

/** Material's navigation bar: 80 over the system's navigation inset. */
const NAVIGATION_BAR = 80;

/**
 * Android: while the tabs are in view (no screen pushed over them), the snackbar keeps over the navigation bar and the
 * work strip on it (`foot`). A leaf of its own that draws nothing, rendered only on Android: the layout itself reads no
 * focus or inset, and iOS's none at all.
 */
function TabsToastAnchor({ foot }: { foot: number }) {
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const tabsShown = useContext(AndroidTabsShown);
  useLayoutEffect(() => {
    if (focused && tabsShown) tabsShown.current = true;
  }, [focused, tabsShown]);
  useToastAnchor(focused ? { height: NAVIGATION_BAR + insets.bottom + foot } : null);
  return null;
}

/**
 * Conversas (the home), Drive (the workspace's files), Agentes, Caixa (`activity`: the inbox, ADR 0218) and Buscar,
 * the same five in a team's and a personal workspace (ADR 0159), each a stack with a native header, held by the
 * system's tabs (UITabBarController on iOS, Material's navigation bar on Android). Threads and missions have no tab
 * since the Drive took theirs (ADR 0035, addendum of 2026-11-29): their list is pushed from You › Work, whose row
 * carries the count of those with something new. A tab change is the system's own: no animation and no haptic of
 * ours.
 *
 * - The system's tab bar on Android, on iOS before 26 and on a wide window (an iPad, an unfolded iPhone Duo): the
 *   system's symbols on iOS and Google's on Android (Agentes: our agent), badges for unread conversations
 *   (Conversas) and what waits on you (Caixa).
 * - On the iPhone where the system has Liquid Glass the tab bar is hidden and each root has the system's bottom
 *   toolbar instead (`SectionBar`): a button for the places whose menu lists Drive, Agents and Inbox (what waits on
 *   you under its name) and Connectors, each opening in a sheet over Chats, and the system's search field. The lists
 *   the Drive and Inbox sheets open on are read once the app is in view (`SectionListsAhead`).
 *
 * The work line goes along: the tab bar's accessory on iOS 26, a strip over the bar elsewhere (Android's 56 tall, a
 * one-line list item), a capsule over the toolbar on the iPhone. On Android the snackbar keeps over the bar and the
 * strip (`TabsToastAnchor`).
 */
export default function TabsLayout() {
  const wide = useWide();
  const docked = DOCK_HERE && !wide;
  const [bar, setBar] = useState(QUIET_BAR);
  const { along } = bar;
  const foot = useMemo(
    () =>
      !along
        ? null
        : docked
          ? { node: <AlongOverToolbar />, height: ALONG_OVER_TOOLBAR }
          : ACCESSORY
            ? null
            : { node: <AlongStrip />, height: STRIP_HEIGHT },
    [along, docked],
  );
  const counts = useMemo(() => ({ waiting: bar.waiting }), [bar.waiting]);
  return (
    <DockCounts.Provider value={counts}>
      <TabFoot.Provider value={foot}>
        <BarSources onChange={setBar} />
        {docked ? (
          <AfterLaunch>
            <SectionListsAhead />
          </AfterLaunch>
        ) : null}
        {Platform.OS === "android" ? <TabsToastAnchor foot={foot?.height ?? 0} /> : null}
        <SystemTabBar chats={bar.chats} waiting={bar.waiting} along={along && !docked} hidden={docked} />
      </TabFoot.Provider>
    </DockCounts.Provider>
  );
}
