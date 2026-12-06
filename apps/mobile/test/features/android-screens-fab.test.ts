import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Android's screens as Material 3 draws them: the tab roots create from a floating action button, selections are a
 * contextual bar, a word that only goes back or opens a screen isn't a word, docked bars are Material's bottom bar.
 * iOS keeps its own bar words and floating capsules.
 */
const src = (path: string) => readFileSync(join(import.meta.dir, "../../src", path), "utf8");
const flat = (text: string) => text.replace(/\s+/g, " ");

describe("the FAB (Material 3's floating action button)", () => {
  const fab = src("ui/Fab.tsx");

  test("a 56 square with 16 corners and a 24 glyph, at Level3, 16 from the end and over the strip", () => {
    expect(fab).toContain("export const FAB_SIZE = 56;");
    expect(fab).toContain("const CORNER = 16;");
    expect(fab).toContain("const GLYPH = 24;");
    expect(fab).toContain("export const FAB_MARGIN = 16;");
    expect(fab).toContain("export const FAB_ROOM = FAB_MARGIN + FAB_SIZE + FAB_MARGIN;");
    expect(fab).toContain("const ELEVATION = 6;");
    // Over the work strip when one stands at the tab root's foot.
    expect(fab).toContain("const foot = useContext(TabFoot)?.height ?? 0;");
    expect(fab).toContain("bottom: FAB_MARGIN + foot,");
    expect(fab).toContain(
      'fab: { position: "absolute", right: FAB_MARGIN, height: FAB_SIZE, borderRadius: CORNER, overflow: "hidden" },',
    );
    expect(src("ui/index.ts")).toContain('export { FAB_MARGIN, FAB_ROOM, FAB_SIZE, Fab, type FabProps } from "./Fab";');
  });

  test("the ink with its glyph in the page's color, a ripple in that color, and Material's disabled look", () => {
    expect(fab).toContain("backgroundColor: disabled ? withAlpha(colors.ink, DISABLED_FILL) : colors.ink,");
    expect(fab).toContain("const ink = disabled ? withAlpha(colors.ink, DISABLED_INK) : colors.bg;");
    expect(fab).toContain("const DISABLED_FILL = 0.12;");
    expect(fab).toContain("const DISABLED_INK = 0.38;");
    expect(fab).toContain("elevation: disabled ? 0 : ELEVATION,");
    expect(fab).toContain("android_ripple={rippleOf(withAlpha(colors.bg, RIPPLE_ALPHA))}");
    expect(fab).not.toContain("haptics");
  });

  test("extended: 16, the glyph, 12, LabelLarge, 20; folded once the list's head has scrolled away", () => {
    expect(fab).toContain("const EXTENDED = { start: 16, gap: 12, end: 20, minWidth: 80 } as const;");
    expect(fab).toContain('const LABEL = { ...systemText("subhead", weights.medium), letterSpacing: 0.1 };');
    expect(fab).toContain("const offset = useScrollOffset(scroll ?? null);");
    expect(fab).toContain("() => offset.get() <= BAR_TITLE_TO,");
    expect(fab).toContain("const labelled = extended && open;");
    // Material's standard motion scheme: DefaultSpatial for the width, DefaultEffects in and FastEffects out.
    expect(fab).toContain("const SPATIAL = springOf(0.9, 700);");
    expect(fab).toContain("const EFFECTS_IN = springOf(1, 1600);");
    expect(fab).toContain("const EFFECTS_OUT = springOf(1, 3800);");
    expect(fab).toContain("layout={reducedMotion ? undefined : RESIZE}");
  });

  test("the snackbar keeps over it while its screen is in view: its top over the navigation bar and the strip", () => {
    expect(fab).toContain("const NAVIGATION_BAR = 80;");
    expect(fab).toContain("const focused = useIsFocused();");
    expect(flat(fab)).toContain(
      "useToastAnchor(focused ? { height: NAVIGATION_BAR + insets.bottom + foot + FAB_MARGIN + FAB_SIZE } : null);",
    );
    // A FAB set aside (Agentes while choosing) isn't drawn at all, so it takes its anchor back.
    expect(src("features/agents/AgentsScreen.tsx")).toContain("{...(FAB_HERE && !picked");
  });
});

describe("Android's tab roots", () => {
  const header = src("features/shared/tabHeader.tsx");

  test("no '+' in the bar: the FAB creates; iOS keeps the bar's '+' to New", () => {
    expect(header).toContain("export const FAB_HERE = ANDROID;");
    expect(flat(header)).toContain(
      'const actions: HeaderAction[] = FAB_HERE ? [] : [{ icon: "plus", sf: "plus", label: t("mobile.new.title"), onPress: openNew }];',
    );
    expect(header).toContain('export const openNew = () => router.push("/new");');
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

  test("Conversas: the extended FAB with New, folding on scroll; the view's menu shows Material's filter", () => {
    const chats = src("features/chats/ChatsScreen.tsx");
    expect(chats).toContain(
      '<Fab icon="plus" label={t("mobile.new.title")} extended scroll={scroll} onPress={openNew} />',
    );
    expect(chats).toContain("bottomInset: FAB_ROOM,");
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

  test("Agentes: a FAB for a new agent (else New), set aside while agents are chosen", () => {
    const agents = src("features/agents/AgentsScreen.tsx");
    expect(agents).toContain("...(creates && !FAB_HERE");
    expect(agents).toContain("{...(FAB_HERE && !picked");
    expect(agents).toContain(
      '<Fab icon="plus" label={t("mobile.agents.create")} onPress={() => router.push("/new-agent")} />',
    );
    expect(agents).toContain('<Fab icon="plus" label={t("mobile.new.title")} onPress={openNew} />');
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
    // The close button starts the bar; the mark, which ends it on a phone (`useTabHeader`'s `trail`), is dropped.
    expect(flat(agents)).toContain(
      'left={ contextual ? ( <IconButton icon="x" label={t("mobile.common.close")} onPress={() => setPicked(null)} /> ) : ( header.left ) }',
    );
    expect(agents).toContain("trail={contextual ? undefined : header.trail}");
    expect(src("features/shared/tabHeader.tsx")).toContain(
      "return { left: trailing ? undefined : button, trail: trailing ? button : undefined, actions };",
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
    const approval = flat(src("features/approvals/ApprovalSheet.tsx"));
    expect(approval).toContain("? { backgroundColor: c.chrome, borderTopWidth: 0 }");
    const page = src("features/me/parts.tsx");
    expect(page).toContain(
      "const footerBottom = ANDROID ? insets.bottom + FOOTER_GAP : Math.max(insets.bottom, FOOTER_GAP);",
    );
    expect(page).toContain("backgroundColor: ANDROID ? c.chrome : c.grouped");
    expect(flat(src("features/chat/ConsultationScreen.tsx"))).toContain(
      "? { paddingTop: 12, paddingBottom: insets.bottom + 12, backgroundColor: c.chrome }",
    );
    const widget = src("features/dashboards/WidgetScreen.tsx");
    expect(widget).toContain("docked: { paddingHorizontal: 16, paddingTop: 12 },");
    expect(widget).toContain("{ paddingBottom: insets.bottom + 12, backgroundColor: c.chrome },");
    expect(flat(src("features/agents/AgentProfileScreen.tsx"))).toContain(
      "? { paddingTop: DOCK_PAD, paddingBottom: bottom + DOCK_PAD, backgroundColor: c.chrome }",
    );
  });

  test("the floating capsules (the effort, the wallpaper's preview) dock across the screen's foot", () => {
    const ai = src("features/ai/AgentAiScreen.tsx");
    expect(ai).toContain('const DOCKED = Platform.OS === "android";');
    expect(ai).toContain(
      'docked: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: SCREEN_X, paddingTop: 12 },',
    );
    expect(ai).toContain("{ paddingBottom: insets.bottom + 12, backgroundColor: colors.chrome },");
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
        "features/approvals/ApprovalSheet.tsx",
        '{Platform.OS === "android" ? <ToastAnchorInView height={dockHeight - 24} /> : null}',
      ],
      [
        "features/me/parts.tsx",
        "{ANDROID ? <ToastAnchorInView height={footerHeight} ridesKeyboard keyboardLift={behind} /> : null}",
      ],
      [
        "features/chat/ConsultationScreen.tsx",
        '{Platform.OS === "android" ? <ToastAnchorInView height={footHeight} /> : null}',
      ],
      ["features/agents/AgentProfileScreen.tsx", "{ANDROID ? <ToastAnchorInView height={height} /> : null}"],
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
    // Measured on Android only: iOS keeps the layouts it had.
    expect(flat(src("features/agents/AgentProfileScreen.tsx"))).toContain(
      "onLayout={ANDROID ? (e) => setHeight(Math.round(e.nativeEvent.layout.height)) : undefined}",
    );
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
