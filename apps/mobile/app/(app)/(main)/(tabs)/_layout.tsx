import { NativeTabs } from "expo-router/native-tabs";
import { memo, useLayoutEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform } from "react-native";
import { useUnreadConversations, useWaitingCount } from "@/features/shared/queries";
import { ALONG_STRIP, alongInAccessory } from "@/features/work-along/logic";
import { AccessoryLine, AlongStrip, useHasWorkAlong } from "@/features/work-along/WorkAlong";
import { TAB_BADGE, tabBadge } from "@/lib/nav";
import type { SFSymbolName } from "@/ui/icons.sf";
import { TabFoot } from "@/ui/LargeTitleScreen";
import { type TabGlyph, tabGlyphKey } from "@/ui/tabGlyphs";
import { tabGlyphFamily } from "@/ui/tabIcons";
import { useTheme } from "@/ui/theme";

/**
 * The tabs, the same in a team's and a personal workspace. `sf`: the system's symbols on iOS, outline and filled when
 * selected (as the system's own apps); Agentes keeps our agent, which the system has no drawing of. Android draws our
 * glyphs (Google's symbols where it has one).
 */
const TABS: {
  name: string;
  glyph: TabGlyph;
  label: string;
  sf?: { default: SFSymbolName; selected: SFSymbolName };
  role?: "search";
}[] = [
  {
    name: "(chats)",
    glyph: "chats",
    label: "mobile.tabs.chats",
    sf: { default: "bubble.left.and.bubble.right", selected: "bubble.left.and.bubble.right.fill" },
  },
  // The workspace's files, named as the Drive is everywhere, in the folder the system's Files app draws. Threads gave
  // it this place: their list is pushed from You › Work (ADR 0035, addendum of 2026-11-29).
  { name: "drive", glyph: "drive", label: "mobile.drive.title", sf: { default: "folder", selected: "folder.fill" } },
  { name: "agents", glyph: "agents", label: "mobile.tabs.agents" },
  {
    name: "activity",
    glyph: "activity",
    label: "mobile.tabs.activity",
    sf: { default: "tray", selected: "tray.fill" },
  },
  // The search role: on iOS 26 the round button apart at the bar's end (like Music); a plain tab on Android. The
  // magnifier never fills, as the system's search tab.
  {
    name: "search",
    glyph: "search",
    label: "mobile.tabs.search",
    sf: { default: "magnifyingglass", selected: "magnifyingglass" },
    role: "search",
  },
];

/** Each tab's glyph, outline and filled when selected, made once: the bar is not handed new icons on every draw. */
const ICONS = Object.fromEntries(
  TABS.map((tab) => [
    tab.name,
    {
      default: <NativeTabs.Trigger.VectorIcon family={tabGlyphFamily} name={tabGlyphKey(tab.glyph, false)} />,
      selected: <NativeTabs.Trigger.VectorIcon family={tabGlyphFamily} name={tabGlyphKey(tab.glyph, true)} />,
    },
  ]),
);

/** Android draws Material's navigation bar (`look`). */
const ANDROID = Platform.OS === "android";

/** iOS 26 holds the work-along line in the bar's own accessory; elsewhere it is a strip on the tab roots. */
const ACCESSORY = alongInAccessory(Platform.OS, Platform.Version);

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
 * Conversas (the home), Drive (the workspace's files), Agentes, Caixa (`activity`: the inbox, ADR 0218) and Buscar in
 * the system tab bar (UITabBarController on iOS, Liquid Glass on iOS 26; Material bottom navigation on Android), the
 * same five in a team's and a personal workspace (ADR 0159). The system's symbols on iOS (Agentes: our agent) and
 * Google's on Android (Agentes: ours), outline, filled when selected, as template images the bar tints. Badges for
 * unread conversations (Conversas: channels and DMs) and what waits on you (Caixa). Threads and missions have no tab
 * since the Drive took theirs (ADR 0035, addendum of 2026-11-29): their list is pushed from You › Work, whose row
 * carries the count of those with something new. Every tab holds a stack with a native header. A tab change is the
 * system's own: no animation and no haptic of ours (the system tab bars give none).
 */
export default function TabsLayout() {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const [bar, setBar] = useState(QUIET_BAR);
  const { along } = bar;
  const counts: Record<string, number> = { "(chats)": bar.chats, activity: bar.waiting };
  const foot = useMemo(() => (along && !ACCESSORY ? { node: <AlongStrip />, height: ALONG_STRIP } : null), [along]);
  // The bar's colors, built once per theme (the system bar is configured again whenever these change). Android's is
  // Material's navigation bar: its own surface a step off the page's (the raised surface in dark, the sunken one in
  // light), the chosen tab's pill a tone of the ink you can see (on the page's own color it vanished), the others' icons
  // and labels in muted, labels 12 medium. iOS keeps the system's bar on the page's color.
  const look = useMemo(
    () =>
      ANDROID
        ? {
            iconColor: { default: colors.muted, selected: colors.ink },
            labelStyle: {
              default: { color: colors.muted, fontSize: 12, fontWeight: "500" as const },
              selected: { color: colors.ink, fontSize: 12, fontWeight: "500" as const },
            },
            surface: scheme === "dark" ? colors.raised : colors.sunken,
            indicator: colors.tonal,
            content: { backgroundColor: colors.bg },
          }
        : {
            iconColor: { default: colors.faint, selected: colors.ink },
            labelStyle: { default: { color: colors.faint }, selected: { color: colors.ink } },
            surface: colors.bg,
            indicator: colors.sunken,
            content: { backgroundColor: colors.bg },
          },
    [colors, scheme],
  );
  return (
    <TabFoot.Provider value={foot}>
      <BarSources onChange={setBar} />
      <NativeTabs
        tintColor={colors.ink}
        iconColor={look.iconColor}
        labelStyle={look.labelStyle}
        backgroundColor={look.surface}
        // iOS draws badge text in white whatever we ask: a red dark enough for it, in both themes.
        badgeBackgroundColor={TAB_BADGE.background}
        badgeTextColor={TAB_BADGE.text}
        indicatorColor={look.indicator}
        rippleColor={colors.plate}
        labelVisibilityMode="labeled"
        // iOS 26: reading down a list, the bar folds to the current tab and comes back on the way up (the system's own).
        minimizeBehavior="onScrollDown"
      >
        {along && ACCESSORY ? (
          <NativeTabs.BottomAccessory>
            <AccessoryLine />
          </NativeTabs.BottomAccessory>
        ) : null}
        {TABS.map((tab) => {
          const label = t(tab.label);
          const count = counts[tab.name] ?? 0;
          const badge = tabBadge(count);
          return (
            <NativeTabs.Trigger
              key={tab.name}
              name={tab.name}
              {...(tab.role ? { role: tab.role } : {})}
              accessibilityLabel={badge ? t("mobile.tabs.withCount", { label, count }) : label}
              contentStyle={look.content}
            >
              {/* `sf` wins on iOS; `src` is Android's (and Agentes' on iOS). */}
              <NativeTabs.Trigger.Icon
                renderingMode="template"
                src={ICONS[tab.name]}
                {...(tab.sf ? { sf: tab.sf } : {})}
              />
              <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
              {badge ? <NativeTabs.Trigger.Badge>{badge}</NativeTabs.Trigger.Badge> : null}
            </NativeTabs.Trigger>
          );
        })}
      </NativeTabs>
    </TabFoot.Provider>
  );
}
