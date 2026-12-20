import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tabCreateAction } from "../../src/features/tabs/logic";
import { contrastRatio } from "../../src/lib/nav";
import { appColors, withAccent } from "../../src/ui/palette";

/**
 * Android's screens: creation in the top bar, contextual selection, and Material's docked action bars.
 * iOS keeps its own bar words and floating capsules.
 */
const src = (path: string) => readFileSync(join(import.meta.dir, "../../src", path), "utf8");
const flat = (text: string) => text.replace(/\s+/g, " ");

describe("Android's tab roots", () => {
  const header = src("features/shared/tabHeader.tsx");

  test("the same plain icon as its neighbours, with its name and action", () => {
    const opened: string[] = [];
    for (const label of ["Novo", "Criar agente"]) {
      const action = tabCreateAction({ label, onPress: () => opened.push(label) });
      expect(action).toEqual({ icon: "plus", sf: "plus", label, onPress: expect.any(Function) });
      action.onPress();
    }
    expect(opened).toEqual(["Novo", "Criar agente"]);
  });

  test("the Drive keeps its create menu and busy state in the bar", () => {
    const menu = [{ label: "Pasta", icon: "folder" as const, sf: "folder" as const, onPress() {} }];
    const add = tabCreateAction({ label: "Novo", menu, disabled: true, onPress() {} });
    expect(add.menu).toBe(menu);
    expect(add.disabled).toBe(true);
  });

  test("the plus stays legible in either theme, including a custom workspace color", () => {
    for (const scheme of ["light", "dark"] as const) {
      for (const accent of [null, "#ffef9a", "#060620", "#bd2367"]) {
        const colors = withAccent(appColors(scheme, "android"), scheme, accent);
        const icon = scheme === "dark" ? colors.ink2 : colors.muted;
        expect(contrastRatio(icon, colors.bg)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test("the workspace's mark is Material's 32 bar avatar with a 16 photo, in a 48 target with a ripple", () => {
    expect(header).toContain("const ORG = ANDROID ? 32 : 34;");
    expect(header).toContain("const ME = ANDROID ? 16 : 18;");
    expect(header).toContain("const TARGET = 48;");
    expect(header).toContain("android_ripple: rippleOf(c.ripple, { borderless: true, radius: RIPPLE_RADIUS })");
    // Held, it still opens the workspaces, felt as Android's own long press.
    expect(header).toContain("if (ANDROID) haptics.medium();");
    expect(header).toContain('router.push("/workspaces-sheet");');
  });

  test("Conversas shows Material's filter and keeps the iOS peek", () => {
    const chats = src("features/chats/ChatsScreen.tsx");
    expect(chats).toContain('const VIEW_ICON = Platform.OS === "android" ? "filter" : "list";');
    expect(chats).toContain("icon: VIEW_ICON,");
    // iOS keeps the team peeking past the list's end.
    expect(chats).toContain("? { pastEnd: (scroll) => <TeamPeek scroll={scroll} agents={peekers} /> }");
  });

  test("Caixa's filters show Material's filter mark on Android", () => {
    const inbox = src("features/activity/ActivityScreen.tsx");
    expect(inbox).toContain('const FILTERS_ICON = Platform.OS === "android" ? "filter" : "list";');
    expect(inbox).toContain("icon: FILTERS_ICON,");
  });
});

describe("choosing is Material 3's contextual bar on Android", () => {
  test("Agents: a close button at the bar's start and no mark at its end, the count as the title, back ends the choice", () => {
    const agents = src("features/agents/AgentsScreen.tsx");
    expect(agents).toContain('const CONTEXTUAL = Platform.OS === "android";');
    expect(agents).toContain(
      'const chosenTitle = picked?.size ? t("newChannel.selected", { count: picked.size }) : t("team.list.bulk.select");',
    );
    expect(agents).toContain('title={contextual ? chosenTitle : t("mobile.agents.title")}');
    expect(agents).toContain(
      '<IconButton icon="x" label={t("mobile.common.close")} onPress={() => setPicked(null)} />',
    );
    // The close button takes the avatar's place at the start of the bar.
    expect(flat(agents)).toContain(
      'left={ contextual ? ( <IconButton icon="x" label={t("mobile.common.close")} onPress={() => setPicked(null)} /> ) : ( header.left ) }',
    );
    expect(agents).toContain('BackHandler.addEventListener("hardwareBackPress", () => {');
    // iOS keeps its "Pronto".
    expect(flat(agents)).toContain(
      '? CONTEXTUAL ? [] : [{ icon: "check", sf: "checkmark", label: t("mobile.common.done"), onPress: () => setPicked(null) }]',
    );
  });

  test("the wiki: a close button where the back arrow was, the count as the title, no Cancelar, back ends it", () => {
    const wiki = src("features/wiki/WikiScreen.tsx");
    expect(wiki).toContain(
      'headerLeft: selecting ? () => <IconButton icon="x" label={closeLabel} onPress={stopSelecting} /> : undefined,',
    );
    expect(wiki).toContain("title={CONTEXTUAL && selecting ? chosenTitle : title}");
    expect(flat(wiki)).toContain(
      '? CONTEXTUAL ? {} : { action: { label: t("common.cancel"), onPress: stopSelecting } }',
    );
    expect(wiki).toContain("if (!CONTEXTUAL || !selecting || !focused) return;");
  });
});

describe("bar words Android has no word for", () => {
  test("a Done that only goes back is iOS's alone", () => {
    for (const path of ["features/dashboards/EditRolesScreen.tsx", "features/live-files/slides/SlideTextScreen.tsx"]) {
      const screen = src(path);
      expect(screen).toContain('const DONE_WORD = Platform.OS !== "android";');
      expect(screen).toContain("{...(DONE_WORD ? { action: { label: t(");
    }
    expect(flat(src("features/calendar/PeoplePickScreen.tsx"))).toContain(
      '{...(Platform.OS === "android" ? {} : { action: { label: t("mobile.common.done"), onPress: () => goBack("/calendar") } })}',
    );
  });

  test("a word that opens a screen (Editar, Configurar) is Material's edit icon button", () => {
    const me = flat(src("features/me/MeScreen.tsx"));
    expect(me).toContain('const EDIT_ICON = Platform.OS === "android";');
    expect(me).toContain(
      'icon: "pen" as const, sf: "pencil" as const, label: t("mobile.me.edit"), onPress: () => open("/me/account"),',
    );
    const profile = flat(src("features/agents/AgentProfileScreen.tsx"));
    expect(profile).toContain('? { actions: [{ icon: "pen" as const, sf: "pencil" as const, ...edit }] }');
    expect(profile).toContain(": { action: { ...edit, opens: true } }");
    const event = flat(src("features/calendar/EventScreen.tsx"));
    expect(event).toContain(
      '? { actions: [{ icon: "pen" as const, sf: "pencil" as const, label: t("calendar.edit"), onPress: edit }] }',
    );
    expect(event).toContain(': { action: { label: t("calendar.edit"), onPress: edit, opens: true } })}');
  });
});

describe("docked bars are Material 3's bottom bar on Android", () => {
  test("16 at the sides, 12 over and under (over the navigation bar's inset), the bars' tone, no line", () => {
    const page = src("features/me/parts.tsx");
    expect(page).toContain(
      "const footerBottom = ANDROID ? insets.bottom + FOOTER_GAP : Math.max(insets.bottom, FOOTER_GAP);",
    );
    expect(page).toContain("{ paddingBottom: footerBottom, backgroundColor: c.grouped }");
    expect(flat(src("features/chat/ConsultationScreen.tsx"))).toContain(
      "? { paddingTop: 12, paddingBottom: insets.bottom + 12, backgroundColor: c.chrome }",
    );
    const widget = src("features/dashboards/WidgetScreen.tsx");
    expect(widget).toContain("docked: { paddingHorizontal: 16, paddingTop: 12 },");
    expect(widget).toContain("{ paddingBottom: insets.bottom + 12, backgroundColor: c.chrome },");
  });

  test("the floating capsules (the effort, the wallpaper's preview) dock across the screen's foot", () => {
    const ai = src("features/ai/AgentAiScreen.tsx");
    expect(ai).toContain('const DOCKED = Platform.OS === "android";');
    expect(ai).toContain(
      'docked: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: SCREEN_X, paddingTop: 12 },',
    );
    expect(ai).toContain("{ paddingBottom: insets.bottom + 12, backgroundColor: colors.raised },");
    const wallpaper = src("features/me/WallpaperPhotoPage.tsx");
    expect(wallpaper).toContain(
      'docked: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, gap: 14 },',
    );
    expect(wallpaper).toContain(
      "style={[styles.docked, { paddingBottom: insets.bottom + 12, backgroundColor: colors.chrome }]}",
    );
  });

  test("the snackbar keeps over each docked bar while its screen is in view, from Android's leaf alone", () => {
    const anchors: [string, string][] = [
      [
        "features/me/parts.tsx",
        "{ANDROID ? <ToastAnchorInView height={footerHeight} ridesKeyboard keyboardLift={behind} /> : null}",
      ],
      [
        "features/chat/ConsultationScreen.tsx",
        '{Platform.OS === "android" ? <ToastAnchorInView height={footHeight} /> : null}',
      ],
      [
        "features/dashboards/WidgetScreen.tsx",
        "{ANDROID ? <ToastAnchorInView height={height} ridesKeyboard keyboardLift={insets.bottom} /> : null}",
      ],
      // The conversation's composer box, rising with the keyboard by its dock's own `lift`.
      [
        "features/chat/ChatScreen.tsx",
        "{(height) => <ToastAnchorInView height={Math.round(height)} ridesKeyboard keyboardLift={lift} />}",
      ],
    ];
    for (const [file, line] of anchors)
      expect({ file, anchored: src(file).includes(line) }).toEqual({ file, anchored: true });
    // Measured on Android only: iOS keeps the layouts it had. (An agent's page has no bar at its foot.)
    expect(flat(src("features/dashboards/WidgetScreen.tsx"))).toContain(
      "onLayout={ANDROID ? (e) => setHeight(Math.round(e.nativeEvent.layout.height)) : undefined}",
    );
    // The conversation's box height reaches its anchor through the dock's store, read in a leaf of its own: kept in the
    // dock's state, each layout of the box (a field growing a line, the working line coming and going) drew the whole
    // dock again.
    const dock = src("features/chat/screen/ChatDock.tsx");
    expect(dock).toContain("onLayout={onComposerBoxLayout}");
    for (const gone of ["toastRoom", "useState", "ToastAnchorInView"])
      expect({ gone, there: dock.includes(gone) }).toEqual({ gone, there: false });
    expect(src("features/chat/ChatScreen.tsx")).toMatch(
      /\{ANDROID && !peeking \? \(\s*<DockRoom dock=\{dock\}>\s*\{\(height\) => <ToastAnchorInView [^}]*\} ridesKeyboard keyboardLift=\{lift\} \/>\}\s*<\/DockRoom>\s*\) : null\}/,
    );
  });

  test("a Você page with no footer keeps three-button navigation readable with the shared band, and tones its bar", () => {
    const page = src("features/me/parts.tsx");
    // The band the system would draw behind three-button navigation (none with gesture navigation, nor on iOS).
    expect(page).toMatch(/\) : \(\s*(?:\/\/[^\n]*\n\s*)*<NavBarScrim color=\{c\.grouped\} \/>\s*\)\}/);
    for (const own of ["THREE_BUTTONS", "NAV_SCRIM", "styles.navScrim", "withAlpha"])
      expect({ own, there: page.includes(own) }).toEqual({ own, there: false });
    // Scrolled under, the bar takes the bars' tone, as `SettingsPage`'s (a page in a pane leaves the pane's bar alone).
    expect(page).toContain("const onScroll = useScrolledBar(usePane() === null);");
    expect(page).toContain("{...(onScroll ? { onScroll } : {})}");
  });
});

test("the wallpaper's preview draws Android's back arrow white over the photo", () => {
  const wallpaper = src("features/me/WallpaperPhotoPage.tsx");
  expect(wallpaper).toContain('const WHITE_BACK = { headerTintColor: "#ffffff" } as const;');
  expect(wallpaper).toContain("{ANDROID ? <Stack.Screen options={WHITE_BACK} /> : null}");
});
