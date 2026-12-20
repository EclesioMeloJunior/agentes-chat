import { isPersonal } from "@agenteschat/client/lib/workspace-mode";
import { type ImageSource, useImage } from "expo-image";
import { Stack, useFocusEffect } from "expo-router";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SearchBarCommands } from "react-native-screens";
import { PERF_BENCH } from "@/lib/perf-bench";
import { useOrg } from "@/providers/org";
import type { SFSymbolName } from "@/ui/icons.sf";
import { SearchSlot, type SearchSlotBar } from "@/ui/searchSlot";
import { tabGlyphSvg } from "@/ui/tabGlyphs";
import { rasterize } from "@/ui/tabIcons";
import { stage } from "../preview/stage";
import { type SearchWords, useSearchModel, useSearchPull } from "../search/model";
import { SearchBody } from "../search/SearchBody";
import { useLatest } from "../shared/parts";
import { useDocked } from "./here";
import {
  DOCK_LABEL,
  type DockPlace,
  MENU_SECTIONS,
  type MenuSection,
  PLACES_SYMBOL,
  SECTION_TITLE,
  type SheetSection,
} from "./logic";
import { openSectionSheet, useDockedRoot } from "./SectionSheet";

/** What the bar says besides the places: what waits on you (under Inbox's name in its menu, and with its button). */
export const DockCounts = createContext<{ waiting: number }>({ waiting: 0 });

/** Where the tabs and their sheets stand: the app's, or a measuring build's preview under `/preview`. */
export const DockBase = createContext("");

/**
 * Each menu row's symbol, outline, as the system's tab bar draws it. Agents is ours (`agentGlyph`).
 */
const SF: Record<Exclude<MenuSection, "agents">, SFSymbolName> = {
  drive: "folder",
  activity: "tray",
};

/** Our agent, the one glyph the system has no drawing of, as an image the menu tints (drawn at the screen's scale). */
function useAgentGlyph() {
  const source = useMemo(() => {
    try {
      return rasterize(tabGlyphSvg("agents", false, "#000000", false), AGENT_GLYPH_PT);
    } catch {
      return null;
    }
  }, []);
  return useImage((source ?? { uri: "" }) as ImageSource);
}

/** The agent's glyph beside the system's symbols in the menu (they draw at about this size). */
const AGENT_GLYPH_PT = 24;

/**
 * A tab root, and on the iPhone where the system has Liquid Glass (`useDocked`, compact width) the system's own bottom
 * toolbar at its foot (expo-router's `Stack.Toolbar`): a button for the places whose menu lists the sections (what
 * waits on you under Inbox's name), the app store right after Inbox, then the workspace's members (a team's: a
 * personal workspace has its people in Settings), each opening in a sheet over Chats, and the system's search field
 * beside it (`Stack.SearchBar` in the toolbar's slot). The search answers in the root's own list (`SearchSlot`): while
 * it is on, the root's content gives way to the search's (`SearchBody`) under the folded title, and leaving it gives
 * the root back. Elsewhere (a wide window, Android, iOS before 26) the system's tab bar holds the tabs and the root is
 * as it is. The toolbar comes after the root's screen: the list stays the screen's first view (the large title
 * folds with it).
 */
export function SectionRoot({ section, children }: { section: DockPlace; children: ReactNode }) {
  return useDocked() ? <Docked section={section}>{children}</Docked> : children;
}

function Docked({ section, children }: { section: DockPlace; children: ReactNode }) {
  const { t } = useTranslation();
  const counts = useContext(DockCounts);
  const base = useContext(DockBase);
  const agent = useAgentGlyph();
  // A personal workspace keeps its people in Settings (ADR 0159 §3): no Members in its menu.
  const personal = isPersonal(useOrg().org);
  // The sections' tabs are hidden here: one of their roots in focus lands on Chats with its sheet up.
  useDockedRoot(section, base);

  // The words are the system field's: it says what is typed, and is told when the search rewrites them (a chip
  // taken out of them, a recent search picked).
  const bar = useRef<SearchBarCommands>(null);
  const typed = useRef("");
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const words = useMemo<SearchWords>(
    () => ({
      q,
      searching,
      setSearching,
      setQ: (next) => {
        setQ(next);
        if (next !== typed.current) {
          typed.current = next;
          bar.current?.setText(next);
        }
      },
      focus: () => bar.current?.focus(),
      blur: () => bar.current?.blur(),
    }),
    [q, searching],
  );
  const model = useSearchModel(words);
  // The bar's close ends the search as the X beside the field does: the field's words cleared, its cancel reported,
  // the keyboard down (`cancelSearch` deactivates the system's search), and the search over at once rather than when
  // the field's events arrive. Leaving for a place ends it the same way.
  const end = useLatest(() => {
    bar.current?.cancelSearch();
    model.cancel();
  });
  // A measuring build's preview types and leaves the search with nobody at the screen: it leaves by the bar's close.
  useFocusEffect(
    useCallback(() => {
      if (!PERF_BENCH) return;
      stage.search = {
        focus: () => bar.current?.focus(),
        type: (text: string) => {
          typed.current = text;
          bar.current?.setText(text);
          model.change(text);
        },
        cancel: end,
      };
    }, [model, end]),
  );

  // Each place opens in a sheet over Chats; the search left on this root is over, the system's field closed with it.
  const open = (to: SheetSection) => {
    if (model.active) end();
    openSectionSheet(to, base);
  };
  const waiting = counts.waiting > 0 ? t("mobile.mission.waitingYou", { count: counts.waiting }) : undefined;
  // The button's name with what waits, in words ("Go to, 3 waiting for you"): a bare count after "Go to" would not say
  // what it counts. The two are joined by each language's own separator.
  const goTo = t("mobile.dock.goTo");
  const placesLabel = waiting ? t("mobile.dock.goToWaiting", { label: goTo, waiting }) : goTo;
  const glyph = (of: MenuSection) => (of === "agents" ? { image: agent } : { icon: SF[of] });

  // The field's handlers keep one identity: expo-router registers the search bar's options anew whenever one changes.
  const onFocus = useCallback(() => setSearching(true), []);
  const onChangeText = useLatest((e: { nativeEvent: { text: string } }) => {
    // The words the field already has are no change. The X reports its cancel and the text it cleared together, and
    // both reach the app before it draws again: the text, read with the search as it was before the cancel, would
    // put back the filters the cancel took out.
    if (e.nativeEvent.text === typed.current) return;
    typed.current = e.nativeEvent.text;
    model.change(e.nativeEvent.text);
  });
  const onSearchButtonPress = useLatest(() => model.remember());
  // The search ends when the system's closes: its X (the cancel the field reports), or `onClose`, which our patch of
  // react-native-screens sends when the search controller is dismissed on its own, and when the field's editing has
  // ended with the controller no longer active. Either is expected to come with a close that skips the cancel (as iOS
  // 27's could with nothing typed), still to be seen on an iPhone. A blur alone ends nothing: the keyboard put away as
  // the list is dragged leaves the system's search on, its field in its search state, and the search's content stays
  // with it, words or none.
  const onClose = useLatest(() => model.cancel());
  // The search's own page always shows it; a root, while it is on.
  const body = useMemo(() => <SearchBody model={model} />, [model]);
  // While it is in view a pull asks for its results again, in place of the root's (the list keeps its refresh control).
  const pull = useSearchPull(model);
  // While the search is on, the top bar is the search's (`LargeTitleScreen`): the tab's own name as its title and one
  // close at its leading side, where iOS puts a mode's close, none of the root's items. Kept as long as the search is
  // on, so the bar is set once as it comes and once as it goes, never while typing.
  const searchTitle = t("mobile.tabs.search");
  const closeLabel = t("mobile.common.close");
  const searchBar = useMemo<SearchSlotBar | null>(
    () =>
      model.active ? { title: searchTitle, close: { icon: "x", sf: "xmark", label: closeLabel, onPress: end } } : null,
    [model.active, searchTitle, closeLabel, end],
  );
  const slot = useMemo(
    () => ({ active: model.active || section === "search", body, bar: searchBar, pull }),
    [model.active, section, body, searchBar, pull],
  );
  return (
    <SearchSlot.Provider value={slot}>
      {children}
      <Stack.SearchBar
        ref={bar}
        placeholder={t("mobile.tabs.search")}
        // The toolbar's slot holds the field where the placement is integrated (UIKit's searchBarPlacementBarButtonItem).
        placement="integrated"
        // The top bar stays while the field is active (UISearchController hides it by default): it carries the
        // search's title and its close.
        hideNavigationBar={false}
        hideWhenScrolling={false}
        obscureBackground={false}
        autoCapitalize="none"
        onFocus={onFocus}
        onChangeText={onChangeText}
        onSearchButtonPress={onSearchButtonPress}
        onCancelButtonPress={onClose}
        onClose={onClose}
      />
      <Stack.Toolbar placement="bottom">
        <Stack.Toolbar.Menu
          // Its own glass beside the field's.
          separateBackground
          // The places, not one of them: every section opens over Chats.
          icon={PLACES_SYMBOL}
          // What waits on you is said with it: the bottom toolbar's menu has no badge (expo-router 58 builds its item
          // with none), and Inbox's row says it too.
          accessibilityLabel={placesLabel}
        >
          {MENU_SECTIONS.map((to) => (
            <Stack.Toolbar.MenuAction
              key={to}
              {...glyph(to)}
              {...(to === "agents" ? { iconRenderingMode: "template" as const } : {})}
              {...(to === "activity" && waiting ? { subtitle: waiting } : {})}
              onPress={() => open(to)}
            >
              {t(DOCK_LABEL[to])}
            </Stack.Toolbar.MenuAction>
          ))}
          {/* The app store right after Inbox, as on the web's sidebar, with its icon: the kit's `apps` on iOS (ADR 0016
              addendum of 2026-12-13). */}
          <Stack.Toolbar.MenuAction icon="square.grid.2x2" onPress={() => open("store")}>
            {t(SECTION_TITLE.store)}
          </Stack.Toolbar.MenuAction>
          {personal ? null : (
            <Stack.Toolbar.Menu inline>
              <Stack.Toolbar.MenuAction icon="person.2" onPress={() => open("members")}>
                {t(SECTION_TITLE.members)}
              </Stack.Toolbar.MenuAction>
            </Stack.Toolbar.Menu>
          )}
        </Stack.Toolbar.Menu>
        <Stack.Toolbar.SearchBarSlot />
      </Stack.Toolbar>
    </SearchSlot.Provider>
  );
}
