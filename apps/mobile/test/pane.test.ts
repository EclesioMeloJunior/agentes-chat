import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { panePillRoom } from "../src/features/chat/pill-room";
import {
  MATERIAL_PANE_BAR,
  PANE_BAR_GAP,
  PANE_BAR_HEIGHT,
  PANE_BAR_SIDE,
  PANE_BUTTON,
  PANE_CAPSULE_PAD,
  paneBarHeight,
  paneCapsuleWidth,
  paneTitleRoom,
} from "../src/ui/pane-bar";

const src = (path: string) => readFileSync(join(import.meta.dir, "../src", path), "utf8");
/** A function's text, from its signature to the next top-level declaration. */
const body = (source: string, start: string, end: string) => {
  const from = source.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  return source.slice(from, source.indexOf(end, from + start.length));
};

describe("a pane's bar (ADR 0212)", () => {
  test("the conversation's 44-point pill fits it; our 40-point buttons sit in a 44-point capsule", () => {
    expect([PANE_BAR_HEIGHT, PANE_BAR_SIDE, PANE_BAR_GAP, PANE_BUTTON, PANE_CAPSULE_PAD]).toEqual([52, 16, 8, 40, 2]);
    expect(paneCapsuleWidth(0, 0)).toBe(0);
    expect(paneCapsuleWidth(1, 0)).toBe(44);
    expect(paneCapsuleWidth(3, 0)).toBe(124);
    // A count beside a mark (an agent's tasks) is first in the capsule, as wide as it measures.
    expect(paneCapsuleWidth(2, 57)).toBe(141);
    expect(paneCapsuleWidth(0, 30)).toBe(34);
  });

  test("the title is centred on the pane, clear of the wider end on both sides, never below zero", () => {
    expect(paneTitleRoom(500, 0)).toBe(452);
    expect(paneTitleRoom(500, 44)).toBe(364);
    expect(paneTitleRoom(100, 60)).toBe(0);
  });

  test("on Android it is Material 3's small app bar: 64 tall, buttons 4 from the edges, the title at 16 or 56", () => {
    expect(paneBarHeight("ios")).toBe(PANE_BAR_HEIGHT);
    expect(paneBarHeight("android")).toBe(64);
    const { edge, titleInset, titleGap } = MATERIAL_PANE_BAR;
    // Nothing at its start: the title at the 16-point keyline. After a 48-point back button: at 56.
    expect(edge + titleInset).toBe(16);
    expect(edge + 48 + titleGap).toBe(56);
    // The last 48-point icon button's 24-point glyph ends 16 from the pane's edge.
    expect(edge + (48 - 24) / 2).toBe(16);
  });

  test("the conversation's pill in a pane: centred, with no back button, clear of its capsule on both sides", () => {
    // "…" alone, the computer and "…", and those with the agent's tasks counted first.
    expect(panePillRoom(480, 0, 0)).toBe(344);
    expect(panePillRoom(480, 1, 0)).toBe(264);
    expect(panePillRoom(480, 1, 57)).toBe(150);
    // A narrow pane with everything in the bar: never below its face and a few letters.
    expect(panePillRoom(360, 1, 57)).toBe(96);
    const pill = src("features/chat/HeaderPill.tsx");
    expect(pill).toContain("const pane = usePane();");
    expect(pill).toMatch(/const room = pane\s*\?\s*panePillRoom\(pane\.width, extraActions, leadRoom\)/);
  });
});

describe("a screen in a pane (ADR 0212)", () => {
  const pane = src("ui/pane.tsx");

  test("the pane tells the screen its bar's height and its width, and mounts it once it knows the width", () => {
    expect(pane).toContain("const barHeight = top + BAR_HEIGHT;");
    expect(pane).toContain("const BAR_HEIGHT = paneBarHeight(os);");
    expect(pane).toContain("<HeaderHeightContext.Provider value={barHeight}>");
    expect(pane).toContain("(width > 0 ? { width, below, bar } : null)");
    expect(pane).toMatch(/\{value \? \(\s*<PaneContext\.Provider value=\{value\}>/);
    // What the screen sizes by the window's width it sizes by the pane's inside one.
    expect(body(pane, "export function useContentWidth()", "\n}\n")).toContain("return pane ? pane.width : width;");
    // A row's sizes are kept by the width it lays out in: its pane's inside one, else the window's (read once, `RowEnv`).
    expect(src("features/chat/look.ts")).toContain("const width = pane ? pane.width : windowWidth;");
  });

  test("its own safe area where a tab bar floats over its foot, and how far that foot stands above the window's", () => {
    expect(pane).toContain(
      "{ownInsets ? <SafeAreaProvider style={styles.fill}>{children}</SafeAreaProvider> : children}",
    );
    expect(pane).toContain("setBelow(Math.max(0, Math.round(windowHeight - (y + height))))");
    // The keyboard rises from the window's edge: the conversation's composer rides it that much less.
    const chat = src("features/chat/ChatScreen.tsx");
    expect(chat).toContain("const lift = Math.max(0, bottomPad - KEYBOARD_GAP) + (pane?.below ?? 0);");
    // Its gesture area keeps the dock's own room above the keys.
    expect(src("features/chat/screen/parts.tsx")).toContain("offset={Math.round(Math.max(0, height - lift + below))}");
  });

  test("the bar the screen sets is drawn by the pane, clear over the screen or above it, its empty parts untouchable", () => {
    const host = body(pane, "function PaneBarHost(", "\n}\n");
    expect(host).toContain("useSyncExternalStore(bar.subscribe, bar.get, bar.get)");
    expect(host).toContain("if (!state || state.over !== over) return null;");
    expect(pane).toMatch(
      /<PaneBarHost bar=\{bar\} top=\{top\} width=\{width\} over=\{false\} \/>\s*<View style=\{styles\.fill\}>/,
    );
    expect(pane).toContain("<PaneBarHost bar={bar} top={top} width={width} over />");
    // iOS's bar and Android's (Material 3's small app bar), each the same parts.
    expect(body(pane, "function PaneBarHost(", "\n}\n")).toContain(
      "return ANDROID ? <MaterialPaneBar state={state} top={top} /> : <PaneBar state={state} top={top} width={width} />;",
    );
    const bar = body(pane, "function PaneBar(", "\n}\n");
    const material = body(pane, "function MaterialPaneBar(", "\n}\n");
    for (const [os, drawn] of [
      ["ios", bar],
      ["android", material],
    ] as const) {
      expect({ os, untouchable: drawn.match(/pointerEvents="box-none"/g)?.length }).toEqual({ os, untouchable: 3 });
      // No back button: the list it was opened from stands beside it.
      expect({ os, back: drawn.includes('icon="back"') }).toEqual({ os, back: false });
    }
    // iOS: its title centred on the pane, clear of the wider end.
    expect(bar).toContain(
      "const room = paneTitleRoom(width, Math.max(hasStart ? ends.start : 0, hasEnd ? ends.end : 0));",
    );
    // Android: 64 tall, its title at the start between the two ends in Title Large over its line in Label Medium.
    expect(material).toContain("{ height: top + MATERIAL_PANE_BAR.height, paddingTop: top },");
    expect(material).toContain("style={[styles.materialTitle, hasStart ? styles.afterStart : null]}");
    expect(material).toContain("variant={BAR_TITLE.variant}");
    expect(material).toContain("style={[BAR_SUBTITLE.style, { color: state.subtitleColor ?? colors.muted }]}");
    expect(pane).toContain("materialBar: { paddingHorizontal: MATERIAL_PANE_BAR.edge },");
    expect(pane).toContain("afterStart: { marginLeft: MATERIAL_PANE_BAR.titleGap },");
  });

  test("the bar's buttons are our icon buttons (a glass capsule on iOS, side by side on Android), presses reaching the latest handler", () => {
    const buttons = body(pane, "function PaneButtons(", "\n}\n");
    expect(buttons).toContain(
      "<IconButton key={b.key} icon={b.icon} label={b.label} disabled={b.disabled} onPress={b.onPress} />",
    );
    expect(buttons).toContain("{lead ? <HeaderSlot slot={lead} /> : null}");
    const capsule = body(pane, "function PaneCapsule(", "\n}\n");
    expect(capsule).toContain("if (ANDROID) return <View style={styles.buttons}>{children}</View>;");
    expect(capsule).toContain("<Glass liquid interactive={false} intensity={40} style={styles.capsule}>");
    // A clear bar's material on Android: the bars' solid tone, no blur and no hairline.
    const backdrop = body(pane, "function PaneBackdrop(", "\n}\n");
    expect(backdrop).toMatch(
      /if \(ANDROID\)\s*return \(\s*<Animated\.View pointerEvents="none" style=\{\[StyleSheet\.absoluteFill, \{ backgroundColor: colors\.chrome \}, fade\]\} \/>/,
    );
    const header = body(pane, "export function usePaneHeader(", "\n}\n");
    expect(header).toContain("onPress: () => latest.current.actions?.[i]?.onPress()");
    expect(header).toContain("pick: (j: number) => latest.current.actions?.[i]?.menu?.[j]?.onPress(),");
    // The bar changes only when what it shows does; the screen's own views redraw in their slots.
    expect(header).toContain("const titleSlot = useHeaderSlot(titleView);");
    expect(header).toContain("}, [plain, titleSlot, leftSlot, rightSlot, leadSlot, scrollY, scrollFrom, scrollTo]);");
    // A screen leaving takes its bar away, never one the next screen already set.
    expect(header).toContain("return () => bar.clear(state);");
    expect(body(pane, "clear(was) {", "},")).toContain("if (bar !== was) return;");
  });

  test("on Android a button's menu opens from the button, Material 3's as on the native bar; iOS still calls onPress", () => {
    const buttons = body(pane, "function PaneButtons(", "\n}\n");
    expect(buttons).toMatch(
      /ANDROID && b\.menu \? \(\s*<BarMenu\s+key=\{b\.key\}\s+action=\{\{ icon: b\.icon, sf: b\.sf, label: b\.label, disabled: b\.disabled, menu: b\.menu \}\}\s+onPick=\{b\.pick\}\s+\/>\s*\) : \(\s*<IconButton key=\{b\.key\}/,
    );
    // The menu's choices are part of what the bar shows (a choice checked anew sets the bar again), their picks
    // reaching the screen's latest handlers.
    const describe = body(pane, "const describe = (", "\n\n");
    expect(describe).toContain("({ icon, sf, label, disabled, menu })");
    expect(describe).toContain("menu: menu?.map(({ label: l, icon: i, sf: s, destructive, checked }) => ({");
  });

  test("the word that saves is the bar's button on both bars; on Android it keeps its place with its spinner while it saves", () => {
    const bar = body(pane, "function PaneBar(", "\n}\n");
    const material = body(pane, "function MaterialPaneBar(", "\n}\n");
    for (const [os, drawn] of [
      ["ios", bar],
      ["android", material],
    ] as const)
      expect({ os, bar: /<Button\s+size="bar"\s+variant="primary"/.test(drawn) }).toEqual({ os, bar: true });
    expect(material).toContain("loading={state.word.busy}");
    expect(bar).not.toContain("loading=");
    expect(body(pane, "export function usePaneHeader(", "\n}\n")).toContain("busy: spec.word.busy ?? false");
  });

  test("on Android a word or the screen's own view that ends the bar ends 16 in, as on a pushed screen's bar", () => {
    const bar = body(pane, "function PaneBar(", "\n}\n");
    const material = body(pane, "function MaterialPaneBar(", "\n}\n");
    // 12 past the bar's 4 (`MATERIAL_PANE_BAR.edge`), where a last icon's glyph ends; the icon buttons need none.
    expect(material).toContain("<View style={[styles.end, state.word || state.right ? styles.materialEnd : null]}>");
    expect(pane).toContain("materialEnd: { marginRight: 12 },");
    expect(MATERIAL_PANE_BAR.edge + 12).toBe(16);
    // The same 12 the native bar's word and view get (`barEnd`).
    expect(src("features/shared/parts.tsx")).toContain("barEnd: { marginRight: 12 },");
    // iOS's pane bar keeps its own sides.
    expect(bar).not.toContain("materialEnd");
  });

  test("PushedHeader draws the same title, line and buttons in a pane: clear over a cover or a conversation", () => {
    const parts = src("features/shared/parts.tsx");
    const header = body(parts, "function PaneHeader({", "/** `PushedHeader` as the navigator's bar");
    expect(header).toMatch(
      /usePaneHeader\(\{\s*title,\s*subtitle,\s*subtitleColor,\s*right,\s*lead,\s*actions,\s*word: action,/,
    );
    expect(header).toContain("over: plate,");
    expect(header).toContain("tone: grouped ? colors.grouped : colors.bg,");
    // The conversation's bar is a clear plate over it: in a pane it floats over the conversation as it does today.
    expect(src("features/chat/screen/ChatHeader.tsx")).toMatch(
      /<PushedHeader\s+title=\{pill \?\? title\}\s+plate\s+solid=\{false\}/,
    );
  });

  test("a tab's root in a pane draws its large title, and its bar (mark, title fading in, buttons) is the pane's", () => {
    const screen = src("ui/LargeTitleScreen.tsx");
    expect(screen).toContain("const pane = usePane();");
    expect(screen).toContain("const base = pane ? { ...own, drawnTitle: true } : own;");
    expect(screen).toContain(
      "return IOS && !props.drawnTitle ? <SystemTitleScreen {...props} /> : <DrawnTitleScreen {...props} />;",
    );
    const drawn = screen.slice(screen.indexOf("function DrawnTitleScreen("));
    expect(drawn).toMatch(/usePaneHeader\(\{\s*title: paneTitle,\s*left,\s*leftActions,\s*actions,\s*over: true,/);
    // Its material comes in with the list, as the title does (the list never reads through a clear bar).
    expect(drawn).toContain("scroll: { y, from: FOLD.barFrom, to: FOLD.barTo },");
    expect(drawn).toContain("{pane ? null : <Stack.Screen options={options} />}");
  });

  test("a conversation in a pane settles at once: nothing slides in", () => {
    const opening = src("features/chat/screen/opening.ts");
    expect(opening).toContain("const inPane = usePane() !== null;");
    expect(opening).toContain("const now = peeking || inPane;");
  });
});
