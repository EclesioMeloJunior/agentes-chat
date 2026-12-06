import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BAR_TITLE_FROM, BAR_TITLE_TO, TITLE_GONE, titleFold, titleSnap } from "../src/ui/title-snap";

const src = (path: string) => readFileSync(join(import.meta.dir, "../src", path), "utf8");
const app = (path: string) => readFileSync(join(import.meta.dir, "../app", path), "utf8");

describe("large titles settle", () => {
  test("a scroll that stops with the title half faded goes on to the nearer of whole and gone", () => {
    expect(TITLE_GONE).toBe(40);
    expect(titleSnap(10, 500)).toBe(0);
    expect(titleSnap(19, 500)).toBe(0);
    expect(titleSnap(21, 500)).toBe(TITLE_GONE);
    expect(titleSnap(39, 500)).toBe(TITLE_GONE);
    // At rest, gone, past it, or pulled down: it stays.
    for (const at of [0, 0.4, 39.6, 40, 120, -30]) expect({ at, to: titleSnap(at, 500) }).toEqual({ at, to: null });
    // A list too short to fold the title away rests where it ends.
    expect(titleSnap(25, 30)).toBeNull();
  });

  test("Android's title folds as Material 3's medium flexible bar: its 48 under the 64 bar, the bar's title over the second half", () => {
    expect(titleFold("ios")).toEqual({ gone: TITLE_GONE, barFrom: BAR_TITLE_FROM, barTo: BAR_TITLE_TO });
    expect(titleFold("android")).toEqual({ gone: 48, barFrom: 24, barTo: 48 });
    // 112 in all once the 48 under the bar are counted (AppBarMediumFlexibleTokens.ContainerHeight).
    expect(64 + titleFold("android").gone).toBe(112);
    const { gone } = titleFold("android");
    expect(titleSnap(23, 500, gone)).toBe(0);
    expect(titleSnap(25, 500, gone)).toBe(gone);
    for (const at of [0, 47.6, 48, -10]) expect({ at, to: titleSnap(at, 500, gone) }).toEqual({ at, to: null });
    expect(titleSnap(25, 40, gone)).toBeNull();
    // The head: Headline Medium (28/36 regular) on Android, its line from the bar's foot with 12 under it.
    const head = src("ui/LargeTitleHead.tsx");
    expect(head).toContain(
      '<Text variant={ANDROID ? "display2" : "display"} accessibilityRole="header" numberOfLines={1}>',
    );
    expect(head).toContain(
      "...(ANDROID ? { paddingTop: 0, paddingBottom: 12 } : { paddingTop: 2, paddingBottom: 10 }),",
    );
    expect(head).toContain("const fade = useScrollFade(y, 0, FOLD.gone);");
    expect(head).toContain("const FOLD = titleFold(os);");
  });

  test("the tabs' and the pushed screens' large titles share the head, the fade and the settling", () => {
    const head = src("ui/LargeTitleHead.tsx");
    expect(head).toContain("const to = titleSnap(contentOffset.y + rest, end, FOLD.gone);");
    expect(head).toContain("if (to !== null) ref.current?.scrollTo({ y: to - rest, animated: true });");
    // A release that won't glide settles at once; one that glides settles when it stops.
    expect(head).toContain("if (target && Math.abs(target.y - e.nativeEvent.contentOffset.y) < 1) settle(e);");
    expect(head).toContain("return { y, onScroll, ref, onScrollEndDrag, onMomentumScrollEnd: settle };");
    // A pushed screen's title is the bar's own on Android too (beside the back button): only the tabs draw theirs.
    expect(src("features/shared/PushedLargeTitle.tsx")).not.toContain("<LargeTitleHead");
    for (const file of ["ui/LargeTitleScreen.tsx"]) {
      const screen = src(file);
      for (const piece of [
        "useLargeTitleScroll(",
        // No settling while the title is folded away, nor while the search's content holds the list.
        "{ snap: !collapsed && !searching }",
        "<LargeTitleHead y=",
        "ref={scroll.ref}",
        // The head's settle, handed straight or called first by a screen that also hears the scroll come to rest.
        "scroll.onScrollEndDrag",
        "scroll.onMomentumScrollEnd",
      ])
        expect({ file, piece, there: screen.includes(piece) }).toEqual({ file, piece, there: true });
      // No numbers of their own, and not the scroll view's snapToOffsets (it stops a fling at its last offset).
      expect({ file, own: /const (TITLE_GONE|BAR_TITLE_FROM|BAR_TITLE_TO) =/.test(screen) }).toEqual({
        file,
        own: false,
      });
      expect({ file, native: screen.includes("snapToOffsets") }).toEqual({ file, native: false });
    }
  });

  test("on iOS the tab roots take the system's large title, set up as the pushed screens'; art behind keeps it drawn", () => {
    const tabs = src("ui/LargeTitleScreen.tsx");
    expect(tabs).toContain(
      "return IOS && !props.drawnTitle ? <SystemTitleScreen {...props} /> : <DrawnTitleScreen {...props} />;",
    );
    const system = tabs.slice(tabs.indexOf("function SystemTitleScreen("), tabs.indexOf("function DrawnTitleScreen("));
    // The system's bar over the tab stacks' clear one (under it the large title stayed expanded over the list).
    expect(system).toContain("const bar = useScrollUnderPushedOptions();");
    expect(system).toMatch(/\.\.\.actionOptions,\s*\.\.\.bar,/);
    expect(system).toContain("headerLargeTitleEnabled: !collapsed,");
    // The scroll view is the screen's first view, insets left to the system; the system's wheel on a pull. Reanimated's,
    // for the search at the root's foot, which moves it on the UI thread (`SearchSwap`).
    expect(system).toMatch(
      /<LivePause paused=\{!focused\}>\s*<Animated\.ScrollView\s+ref=\{list\}\s+contentInsetAdjustmentBehavior="automatic"/,
    );
    expect(system).not.toContain("<View style={[styles.screen");
    expect(system).toContain("<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />");
    expect(system).not.toContain("PullOrbit");
    // Drawn: the orbit in place of the hidden wheel.
    const drawn = tabs.slice(tabs.indexOf("function DrawnTitleScreen("));
    expect(drawn).toContain("tintColor={PULL_TINT}");
    expect(drawn).toContain("<PullOrbit refreshing={pull.refreshing} />");
    // Only Conversas, its sky behind the bar, draws it; every tab root hands its pull over.
    expect(src("features/chats/ChatsScreen.tsx")).toContain("      drawnTitle\n");
    for (const file of [
      "features/chats/ChatsScreen.tsx",
      "features/agents/AgentsScreen.tsx",
      "features/activity/ActivityScreen.tsx",
      "features/drive/DriveScreen.tsx",
    ]) {
      const screen = src(file);
      expect({ file, pull: screen.includes("pull={pull}"), orbit: screen.includes("PullOrbit") }).toEqual({
        file,
        pull: true,
        orbit: false,
      });
    }
    for (const file of ["features/agents/AgentsScreen.tsx", "features/activity/ActivityScreen.tsx"])
      expect({ file, drawn: src(file).includes("drawnTitle") }).toEqual({ file, drawn: false });
  });

  test("Android's tab roots end the bar with the workspace's mark, after the buttons, where Material 3 puts an avatar", () => {
    // The screen hands its `trail` to the bar's options, the system's title and the drawn one alike (the search's close
    // takes the bar's items only on the iPhone's toolbar, which has no trail).
    const tabs = src("ui/LargeTitleScreen.tsx");
    expect(tabs).toContain("trail?: ReactNode;");
    expect(
      tabs.match(
        /useHeaderActionOptions\(searchItems\(search\) \?\? \{ right: actions, left, leftActions, trail \}\)/g,
      ),
    ).toHaveLength(2);
    // Android draws it last, after the lead and the icon buttons, in the same row; a bar with only the mark has it too.
    const bar = src("ui/headerActions.tsx");
    expect(bar).toContain("const trailSlot = useHeaderSlot(trail ?? null);");
    expect(bar).toContain("actions.length || hasLead || hasTrail");
    const android = bar.slice(bar.indexOf("options.headerRight ="), bar.indexOf("</HeaderCapsule>"));
    expect(android.indexOf("{hasTrail ? <HeaderSlot slot={trailSlot} /> : null}")).toBeGreaterThan(
      android.indexOf("{actions.map("),
    );
    expect(bar).toContain("[signature, hasLeft, leftSlot, hasLead, leadSlot, hasTrail, trailSlot]");
    // iOS's right items never read it: the system's buttons only, the lead first.
    const ios = bar.slice(bar.indexOf("options.unstable_headerRightItems ="), bar.indexOf("options.headerRight ="));
    expect(ios).not.toContain("trail");
    // The tabs' bar gives the mark as `trail` on Android outside a pane; in a pane's bar and on iOS it leads.
    const header = src("features/shared/tabHeader.tsx");
    expect(header).toContain("const trailing = ANDROID && pane === null;");
    expect(header).toContain(
      "return { left: trailing ? undefined : button, trail: trailing ? button : undefined, actions };",
    );
    expect(src("features/drive/DriveScreen.tsx")).toContain("trail={header.trail}");
    // Agentes' choice bar has its X at the start and no mark at the end.
    expect(src("features/agents/AgentsScreen.tsx")).toContain("trail={contextual ? undefined : header.trail}");
    for (const file of ["features/chats/ChatsScreen.tsx", "features/activity/ActivityScreen.tsx"])
      expect({ file, spread: src(file).includes("{...header}") }).toEqual({ file, spread: true });
  });

  test("Android's Search tab has no bar from its first frame: its search bar stands in the bar's place", () => {
    const layout = app("(app)/(main,sheet)/(tabs)/search/_layout.tsx");
    expect(layout).toContain('const ROOT = Platform.OS === "android" ? { headerShown: false } : undefined;');
    expect(layout).toContain('<TabStack title={t("mobile.find.title")} {...(ROOT ? { root: ROOT } : {})} />');
    // The tab's stack sets the root's own options with its title, for the first frame.
    const nav = src("ui/navigation.tsx");
    expect(nav).toContain(
      "export function TabStack({ title, root }: { title: string; root?: NativeStackNavigationOptions })",
    );
    expect(nav).toContain('<Stack.Screen name="index" options={root ? { title, ...root } : { title }} />');
    // The other tabs keep their bar: nothing of the root's own set by their stack but its title.
    for (const tab of ["(chats)", "agents", "activity", "drive"]) {
      const stack = app(`(app)/(main,sheet)/(tabs)/${tab}/_layout.tsx`);
      expect({ tab, title: /<TabStack title=\{t\("mobile\.\w+\.title"\)\} \/>/.test(stack) }).toEqual({
        tab,
        title: true,
      });
    }
  });

  test("the title's coming and going is built once, on the theme's motion, never while rendering", () => {
    const head = src("ui/LargeTitleHead.tsx");
    expect(head).toContain("const TITLE_IN = FadeIn.duration(motion.base).easing(motion.easeOut);");
    expect(head).toContain("const TITLE_OUT = FadeOutUp.duration(motion.fast).easing(motion.easeOut);");
    for (const file of ["ui/LargeTitleScreen.tsx", "ui/LargeTitleHead.tsx", "features/shared/PushedLargeTitle.tsx"])
      expect({ file, inRender: /(entering|exiting|layout)=\{[^}]*\.duration\(/.test(src(file)) }).toEqual({
        file,
        inRender: false,
      });
  });
});
