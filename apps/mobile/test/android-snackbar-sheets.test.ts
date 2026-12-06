import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { composerLift } from "../src/features/chat/dock-height";
import { appColors } from "../src/ui/palette";
import { onAnchors, publishAnchor, publishedAnchors, snackbarFloor, type ToastAnchor } from "../src/ui/toast-anchors";

const src = (path: string) => readFileSync(join(import.meta.dir, "../src", path), "utf8");
/** The text with every run of whitespace as one space (lines the formatter may wrap). */
const flat = (text: string) => text.replace(/\s+/g, " ");
/** A piece of a file, from where `start` is to where `end` is after it. */
const between = (source: string, start: string, end: string) => {
  const from = source.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  const to = source.indexOf(end, from + start.length);
  expect(to).toBeGreaterThan(from);
  return source.slice(from, to);
};

/** WCAG contrast of two "#rrggbb". */
function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("Android's toast is Material 3's snackbar", () => {
  const toast = src("ui/Toast.tsx");
  const view = between(toast, "function SnackbarView(", "\nconst styles = StyleSheet.create(");
  const layer = between(toast, "function SnackbarLayer(", "\n/**");

  test("at the bottom: over what stands highest there (the safe area's bottom by default) and over the keyboard as they move", () => {
    // The same list until an anchor comes or goes, so its worklet is made again only then.
    expect(layer).toContain("const anchors = useSyncExternalStore(onAnchors, publishedAnchors);");
    // keyboard-controller's own values (the height negative while up, how far it has come in), read without its hooks'
    // change of the window's keyboard mode.
    expect(layer).toContain("const { height: keyboard, progress } = useKeyboardContext().reanimated;");
    expect(layer).toContain("const navigation = insets.bottom;");
    expect(layer).toContain("const floor = snackbarFloor(anchors, keyboard.get(), progress.get(), navigation);");
    expect(layer).toContain("return { transform: [{ translateY: -(floor + SNACK_GAP) }] };");
    expect(toast).toContain('snackLayer: { position: "absolute", bottom: 0, alignItems: "center" },');
    // Compose pads its snackbar 12 all round: the toast's sides.
    expect(toast).toContain("const SNACK_GAP = TOAST_SIDE;");
    expect(layer).toContain("<TrueSheetOverlay>");
    expect(layer).toMatch(/<GestureHandlerRootView pointerEvents="box-none" style=\{styles\.snackRoot\}>/);
  });

  test("the bottom's chrome publishes itself and each takes its own back; the list read stays the same until one comes or goes", () => {
    const anchor = between(toast, "export function useToastAnchor(", "\n}\n");
    expect(anchor).toContain("if (!ANDROID || height === undefined) return;");
    expect(anchor).toContain("return publishAnchor({ height, ridesKeyboard: rides, keyboardLift: lift });");
    expect(anchor).toContain("}, [height, rides, lift]);");
    expect(toast).not.toContain("latestAnchor");
    expect(toast).not.toContain("topAnchor");
    const anchors = src("ui/toast-anchors.ts");
    expect(anchors).toMatch(
      /export interface ToastAnchor \{\s*height: number;\s*ridesKeyboard\?: boolean;\s*keyboardLift\?: number;\s*\}/,
    );

    let heard = 0;
    const stop = onAnchors(() => {
      heard += 1;
    });
    const before = publishedAnchors();
    // Read twice with nothing new: the same list, so `useSyncExternalStore` keeps its snapshot.
    expect(publishedAnchors()).toBe(before);
    const tab: ToastAnchor = { height: 128 };
    const takeTabBack = publishAnchor(tab);
    // Two alike are two publishes: each takes only its own back.
    const takeTwinBack = publishAnchor(tab);
    const both = publishedAnchors();
    expect(both).not.toBe(before);
    expect(publishedAnchors()).toBe(both);
    expect(both.length).toBe(before.length + 2);
    expect(heard).toBe(2);
    takeTwinBack();
    expect(publishedAnchors().length).toBe(before.length + 1);
    expect(publishedAnchors()).toContainEqual(tab);
    // Taken back twice, the second time changes nothing and tells no one.
    takeTwinBack();
    expect(heard).toBe(3);
    takeTabBack();
    expect(publishedAnchors()).toEqual(before);
    expect(heard).toBe(4);
    stop();
    publishAnchor(tab)();
    expect(heard).toBe(4);
  });

  test("with the keyboard up the snackbar keeps over the keyboard itself: edge to edge its height reaches from the window's edge", () => {
    const navigation = 48;
    // Nothing published: over the system's navigation, then over the keyboard (whose height has the navigation under
    // it already), not the navigation's height over the keyboard's.
    expect(snackbarFloor([], 0, 0, navigation)).toBe(48);
    expect(snackbarFloor([], -330, 1, navigation)).toBe(330);
    // A tab root's navigation bar and its FAB don't ride: the keyboard covers them, and the snackbar keeps over it.
    const tabs: ToastAnchor = { height: 80 + navigation };
    const fab: ToastAnchor = { height: 80 + navigation + 16 + 56 };
    expect(snackbarFloor([tabs, fab], 0, 0, navigation)).toBe(200);
    expect(snackbarFloor([tabs, fab], -330, 1, navigation)).toBe(330);
    // A keyboard lower than the FAB's top leaves the FAB the higher.
    expect(snackbarFloor([tabs, fab], -150, 0.5, navigation)).toBe(200);
  });

  test("a riding bar's snackbar rises as the bar does: the keyboard's height less its sticky view's offset", () => {
    const navigation = 48;
    // A phone's conversation over three-button navigation: the box (its 6, the field's 49, its bottom padding of 48),
    // its sticky view's `lift` that bottom padding less the 8 kept over the keys.
    const box: ToastAnchor = { height: 6 + 49 + 48, ridesKeyboard: true, keyboardLift: 48 - 8 };
    expect(snackbarFloor([box], 0, 0, navigation)).toBe(103);
    expect(snackbarFloor([box], -330, 1, navigation)).toBe(103 + 330 - 40);
    // On its way in, as the conversation reads its own dock's rise.
    for (const [keyboard, progress] of [
      [-165, 0.5],
      [-33, 0.1],
      [-330, 1],
    ] as const)
      expect(snackbarFloor([box], keyboard, progress, navigation)).toBe(
        box.height + composerLift(keyboard, progress, 40),
      );
    // A bar a keyboard's padding raises (no offset) rises by the keyboard's whole height.
    const padded: ToastAnchor = { height: 112, ridesKeyboard: true };
    expect(snackbarFloor([padded], -330, 1, navigation)).toBe(112 + 330);
    // An offset is a riding bar's alone: one that doesn't ride stays where the keyboard covers it.
    expect(snackbarFloor([{ height: 112, keyboardLift: 48 }], -330, 1, navigation)).toBe(330);
  });

  test("with the keyboard up, a composer that rode up above it wins over a taller FAB the keyboard covers", () => {
    // A wide screen shows the list's FAB and the open conversation side by side in the same focused tab: the FAB over
    // the 80 navigation bar, and the composer's one-line box in a pane whose foot stands that bar's height up, its
    // sticky view's `lift` holding that foot.
    const navigation = 48;
    const below = 80 + navigation;
    const fab: ToastAnchor = { height: 80 + navigation + 16 + 56 };
    const composer: ToastAnchor = { height: 65 + below, ridesKeyboard: true, keyboardLift: 2 + below };
    // The keyboard down, the FAB stands higher; up, the composer that rode over it does.
    expect(snackbarFloor([fab, composer], 0, 0, navigation)).toBe(200);
    expect(snackbarFloor([fab, composer], -330, 1, navigation)).toBe(65 + below + 330 - (2 + below));
    // Whichever came first.
    expect(snackbarFloor([composer, fab], -330, 1, navigation)).toBe(
      snackbarFloor([fab, composer], -330, 1, navigation),
    );
    expect(snackbarFloor([composer, fab], 0, 0, navigation)).toBe(200);
  });

  test("a docked bar is published only while its screen is in view, from the window's bottom (a pane's foot under it)", () => {
    const leaf = between(toast, "export function ToastAnchorInView(", "\n}\n");
    expect(leaf).toContain("const inView = useIsFocused();");
    expect(leaf).toContain("const below = usePane()?.below ?? 0;");
    // The sticky view's offset goes as it is given: the conversation's `lift` holds a pane's foot already.
    expect(leaf).toContain(
      "useToastAnchor(inView && height > 0 ? { height: height + below, ridesKeyboard, keyboardLift } : null);",
    );
    expect(leaf).toContain("return null;");
  });

  test("a bar that publishes itself takes the offset of the sticky view around it: a settings form's docked action", () => {
    const anchor = between(toast, "export function useToastAnchor(", "\n}\n");
    expect(anchor).toContain("const carried = useContext(KeyboardLiftContext);");
    expect(anchor).toContain("const lift = rides ? (anchor?.keyboardLift ?? carried) : 0;");
    expect(toast).toContain("const KeyboardLiftContext = createContext(0);");
    expect(toast).toContain(
      "return <KeyboardLiftContext.Provider value={lift}>{children}</KeyboardLiftContext.Provider>;",
    );
    // The action rises by the keyboard's height less its home indicator's room (Android has no ‹ › bar under it).
    const settings = src("features/settings/parts.tsx");
    expect(settings).toContain("const behind = insets.bottom - toolbarRoom;");
    expect(flat(settings)).toContain("<KeyboardStickyView offset={{ opened: behind }}");
    expect(settings).toMatch(
      /<ToastKeyboardLift lift=\{behind\}>\s*<BottomBar bottom=\{insets\.bottom\} ridesKeyboard>\s*\{bottom\}\s*<\/BottomBar>\s*<\/ToastKeyboardLift>/,
    );
  });

  test("its shape and words are SnackbarTokens': inverse surface, 4 at the corners, 48 for a line, Level3, 600 at most", () => {
    const snack = between(toast, "  snack: {", "},");
    for (const part of [
      'width: "100%",',
      "maxWidth: 600,",
      "minHeight: 48,",
      "borderRadius: 4,",
      "elevation: 6,",
      "paddingLeft: 16,",
      "paddingRight: 16,",
      "gap: 8,",
    ])
      expect({ part, there: snack.includes(part) }).toEqual({ part, there: true });
    // 8 to the end past an action; its words 14 above and below, so two lines make the 68.
    expect(toast).toContain("snackBeside: { paddingRight: 8 },");
    expect(toast).toContain("snackText: { flex: 1, minWidth: 0, paddingVertical: 14 },");
    expect(14 + 20 + 20 + 14).toBe(68);
    // Body Medium for its words, Label Large for its action (a text button: 40 tall, 12 at its sides).
    expect(toast).toContain("snackWords: { fontWeight: weights.regular, letterSpacing: 0.25 },");
    expect(toast).toContain(
      'snackAction: { minHeight: 40, paddingHorizontal: 12, borderRadius: 20, justifyContent: "center" },',
    );
    expect(toast).toContain("snackActionWord: { fontWeight: weights.medium, letterSpacing: 0.1 },");
    // A line's message may take two lines; with a second line under it, one each.
    expect(view).toContain('<Text variant="subhead" numberOfLines={item.subtitle ? 1 : 2} style={words}>');
    // No icon and no face.
    expect(view).not.toContain("<Icon");
    expect(view).not.toContain("AgentAvatar");
    expect(view).not.toContain("<Glass");
  });

  test("its colors are the inverse roles: the ink, the page's color, the accent that reads on it (4.5:1 at least)", () => {
    const colors = between(toast, "function useSnackbarColors(", "\n}\n");
    expect(colors).toContain('surface: scheme === "dark" ? colors.ink : colors.ink2,');
    expect(colors).toContain("words: colors.bg,");
    expect(colors).toContain('action: scheme === "dark" ? inside.agent : colors.agent2,');
    expect(colors).toContain("const inside = withAccent(appColors(other), other, skyAccent());");
    const light = appColors("light");
    const dark = appColors("dark");
    expect(contrast(light.agent2, light.ink2)).toBeGreaterThan(4.5);
    expect(contrast(light.agent, dark.ink)).toBeGreaterThan(4.5);
    expect(contrast(light.bg, light.ink2)).toBeGreaterThan(4.5);
    expect(contrast(dark.bg, dark.ink)).toBeGreaterThan(4.5);
  });

  test("it grows in and fades out on Material's motion, stays Material's times as long as accessibility asks", () => {
    expect(toast).toContain("const SNACK_IN = { duration: 300, easing: Easing.bezier(0.05, 0.7, 0.1, 1) };");
    expect(toast).toContain("const SNACK_OUT = { duration: 200, easing: Easing.bezier(0.3, 0, 0.8, 0.15) };");
    expect(toast).toContain("const SNACK_FROM = 0.8;");
    expect(view).toMatch(
      /opacity\.set\(withTiming\(1, SNACK_IN\)\);\s*if \(!reducedMotion\) scale\.set\(withTiming\(1, SNACK_IN\)\);/,
    );
    expect(view).toContain("opacity.set(withTiming(0, SNACK_OUT));");
    // Short 4 s, long 10 s with an action, each the system's recommendation for the person's timeout.
    expect(toast).toContain("const SNACK_MS = 4000;");
    expect(toast).toContain("const SNACK_ACTION_MS = 10000;");
    expect(toast).toContain("AccessibilityInfo.getRecommendedTimeoutMillis(ms)");
    expect(toast).toContain("stays.set(ms, Math.max(ms, recommended));");
    expect(view).toMatch(
      /const time = item\.action \? SNACK_ACTION_MS : SNACK_MS;\s*arm\(stayOf\(time\)\);\s*askStay\(time\);/,
    );
    // No haptic: Material's snackbars don't buzz, on arrival or on their action.
    expect(view).not.toContain("haptics");
    expect(view).not.toContain("toastHaptic");
  });

  test("a swipe toward the end puts it away as Android's own snackbar: half its width, or a fling that way", () => {
    expect(toast).toContain("const SWIPE_AWAY = 0.5;");
    expect(toast).toContain("const SWIPE_FLING = 50;");
    expect(toast).toContain("const SWIPE_FADE_FROM = 0.1;");
    expect(toast).toContain("const SWIPE_FADE_TO = 0.6;");
    expect(view).toContain(".activeOffsetX([-6, 6])");
    expect(view).toContain("x.set(next * TO_END > 0 ? next : 0);");
    expect(view).toMatch(
      /const away =\s*Math\.abs\(e\.velocityX\) >= SWIPE_FLING \? e\.velocityX \* TO_END > 0 : x\.get\(\) \* TO_END >= SWIPE_AWAY \* wide;/,
    );
    expect(view).toContain("scheduleOnRN(leave, true);");
    // Its time holds under a finger as the toast's does, and the tap still runs the action or puts it away.
    expect(view).toMatch(/\.onBegin\(\(\) => \{\s*scheduleOnRN\(hold\);/);
    expect(view).toMatch(/\.onFinalize\(\(\) => \{\s*scheduleOnRN\(release\);/);
    expect(view).toContain("if (e.x >= actionFrom.get() && e.x <= actionTo.get()) scheduleOnRN(act);");
    expect(view).toContain("return Gesture.Exclusive(pan, tap);");
    // The pressed action shows Material's state layer: its color at 10%.
    expect(toast).toContain("const PRESSED_LAYER = 0.1;");
    expect(view).toContain("const pressed = useAnimatedStyle(() => ({ opacity: PRESSED_LAYER * actionDown.get() }));");
  });
});

describe("Android's sheets are Material 3's modal bottom sheet", () => {
  const sheet = src("ui/Sheet.tsx");

  test("28 at the top corners, the scrim at 32%, Level1, a 32 × 4 handle 22 from the top in the muted ink", () => {
    expect(sheet).toMatch(
      /export const ANDROID_SHEET = \{\s*corner: 28,\s*scrim: 0\.32,\s*elevation: 1,\s*handle: \{ width: 32, height: 4, space: 22 \},\s*\} as const;/,
    );
    const look = between(sheet, "function useSheetLook()", "\n}\n");
    expect(look).toMatch(/\.\.\.\(Platform\.OS === "android"\s*\?\s*\{\s*cornerRadius: ANDROID_SHEET\.corner,/);
    expect(look).toContain("dimOpacity: ANDROID_SHEET.scrim,");
    expect(look).toContain("elevation: ANDROID_SHEET.elevation,");
    expect(look).toContain("topMargin: ANDROID_SHEET.handle.space,");
    expect(look).toContain("color: inside.muted,");
    expect(look).toContain("adaptive: false,");
    // iOS keeps the system's sheet, and the list it scrolls UIKit's own edges (`SHEET_LIST_EDGES`).
    expect(look).toMatch(/: \{ scrollableOptions: SHEET_LIST_EDGES \}\),\s*\}\),\s*\[inside, t\],/);
  });

  test("what a sheet holds starts under the handle's band, 48 down (iOS keeps its 24)", () => {
    expect(sheet).toContain(
      'export const SHEET_TOP = Platform.OS === "android" ? ANDROID_SHEET.handle.space * 2 + ANDROID_SHEET.handle.height : 24;',
    );
    expect(22 * 2 + 4).toBe(48);
    expect(sheet).toContain("export function useSheetBody(top = SHEET_TOP): ViewStyle {");
    expect(sheet).toContain("const body = useSheetBody(header ? 8 : SHEET_TOP);");
    expect(src("ui/SheetScreen.tsx")).toContain("const body = useSheetBody();");
  });
});

describe("Android's bot check rises as a modal bottom sheet", () => {
  const check = src("features/auth/HumanCheck.tsx");
  const android = between(check, "function AndroidCheckSheet(", "\nconst ACTIVATE");

  test("attached to the bottom edge with 28 at its top corners, its handle, the scrim black at 32% in both themes", () => {
    const sheet = between(check, "  androidSheet: {", "},");
    for (const part of [
      "left: 0,",
      "right: 0,",
      "bottom: 0,",
      "borderTopLeftRadius: ANDROID_SHEET.corner,",
      "borderTopRightRadius: ANDROID_SHEET.corner,",
      "elevation: ANDROID_SHEET.elevation,",
      "paddingTop: SHEET_TOP,",
    ])
      expect({ part, there: sheet.includes(part) }).toEqual({ part, there: true });
    expect(android).toContain("paddingBottom: insets.bottom + ANDROID_BOTTOM,");
    expect(android).toContain("backgroundColor: inside.grouped,");
    expect(check).toContain('const SCRIM = withAlpha("#000000", ANDROID_SHEET.scrim);');
    const handle = between(check, "  handle: {", "},");
    expect(handle).toContain("top: ANDROID_SHEET.handle.space,");
    expect(handle).toContain("width: ANDROID_SHEET.handle.width,");
    expect(handle).toContain("height: ANDROID_SHEET.handle.height,");
    expect(android).toContain("style={[styles.handle, { backgroundColor: inside.muted }]}");
    // Its title starts at the start, as Material's text does; iOS keeps its card, centered.
    expect(android).toContain('<Text variant="title" accessibilityRole="header">');
    expect(check).toContain('<Text variant="title" accessibilityRole="header" style={CENTER}>');
  });

  test("a drag down, the scrim, back or Cancel takes it down on Material's sheet motion, then calls the check off", () => {
    expect(check).toContain("const SLIDE = { duration: 300, easing: Easing.bezier(0.4, 0, 0.2, 1) };");
    expect(check).toContain("const LET_GO = 56;");
    expect(check).toContain("const FLING = 125;");
    expect(android).toContain(
      "const down = Math.abs(e.velocityY) > FLING ? e.velocityY > 0 : e.translationY > LET_GO;",
    );
    expect(android).toMatch(
      /withTiming\(tall\.get\(\) \|\| screen, SLIDE, \(done\) => \{\s*if \(done\) scheduleOnRN\(cancel\);/,
    );
    expect(android).toContain("onPress={lower}");
    expect(android).toMatch(
      /BackHandler\.addEventListener\("hardwareBackPress", \(\) => \{\s*lower\(\);\s*return true;/,
    );
    // The hook's own back stays iOS's (where it never fires): Android's sheet goes down first.
    expect(check).toMatch(/Keyboard\.dismiss\(\);[\s\S]*if \(ANDROID\) return;\s*const back = BackHandler/);
  });

  test("one WebView hidden or open on both systems: only styles change, never a new page", () => {
    expect(check).toMatch(
      /<AndroidCheckSheet open=\{open\} onCancel=\{stop\}>\s*\{turnstile\}\s*<\/AndroidCheckSheet>/,
    );
    expect(check.match(/\{turnstile\}/g)?.length).toBe(2);
    expect(check.match(/<WebView\s/g)?.length).toBe(1);
    expect(android).toMatch(/\{children\}\s*\{open \? <Button variant="secondary" wide/);
    // Hidden, the one-pixel view isn't moved, and it is drawn only once it is below the edge.
    expect(android).toContain(
      "const slide = useAnimatedStyle(() => ({ opacity: shown.get(), transform: [{ translateY: y.get() }] }));",
    );
    expect(android).toMatch(/if \(!open\) \{\s*shown\.set\(0\);\s*y\.set\(0\);/);
  });
});
