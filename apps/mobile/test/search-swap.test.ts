import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { durations } from "@agenteschat/tokens";
import { pullWhileSearching, rootOpacity, SEARCH_RISE, searchIn, searchLift, searchOut } from "../src/ui/search-swap";

const APP = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(APP, path), "utf8");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });

describe("the search at a tab root's foot crossfades with the root's content, in the root's own list", () => {
  test("a list scrolled down goes to its top for the search, and the root's content stays where it was on the screen", () => {
    // The content's top meets the bar's foot at -100 (the drawn title's inset).
    expect(searchIn(-100, -100)).toEqual({ to: -100, shift: 0 });
    // Within half a point of its top it is at its top: it stays.
    expect(searchIn(-99.6, -100)).toEqual({ to: -99.6, shift: 0 });
    expect(searchIn(540, -100)).toEqual({ to: -100, shift: -640 });
    // Wherever it was, a point of the root's content is where it was on the screen: shifted as far as the list moved.
    for (const offset of [-100, -60, 0, 37.5, 900, 12000]) {
      const { to, shift } = searchIn(offset, -100);
      for (const at of [0, 120, 2400]) expect(at + shift - to).toBeCloseTo(at - offset, 6);
    }
  });

  test("leaving, the list goes back to where the root was, and the search's content stays put as it fades", () => {
    expect(searchOut(-100, 540)).toEqual({ to: 540, shift: 640 });
    expect(searchOut(300, 540)).toEqual({ to: 540, shift: 240 });
    for (const offset of [-100, 0, 450]) {
      const { to, shift } = searchOut(offset, 900);
      for (const at of [0, 80, 1600]) expect(at + shift - to).toBeCloseTo(at - offset, 6);
    }
  });

  test("a short crossfade: in on the theme's arrival rising a few points, out a little faster; Reduce Motion only fades", () => {
    expect(SEARCH_RISE).toBeGreaterThan(0);
    expect(SEARCH_RISE).toBeLessThanOrEqual(8);
    expect([rootOpacity(0), rootOpacity(0.5), rootOpacity(1)]).toEqual([1, 0.5, 0]);
    expect([searchLift(0, SEARCH_RISE), searchLift(1, SEARCH_RISE)]).toEqual([SEARCH_RISE, 0]);
    // Reduce Motion: no rise, the fade alone.
    expect([searchLift(0, 0), searchLift(0.4, 0), searchLift(1, 0)]).toEqual([0, 0, 0]);
    // About 200 ms in, about 150 ms out.
    expect(durations.base).toBeGreaterThanOrEqual(160);
    expect(durations.base).toBeLessThanOrEqual(220);
    expect(durations.fast).toBeGreaterThanOrEqual(120);
    expect(durations.fast).toBeLessThan(durations.base);
    const swap = read("src/ui/SearchSwap.tsx");
    expect(swap).toContain("const SEARCH_IN = { duration: motion.base, easing: motion.easeOut };");
    expect(swap).toContain("const SEARCH_OUT = { duration: motion.fast, easing: motion.easeOut };");
    expect(swap).toContain("k.set(withTiming(1, SEARCH_IN));");
    expect(swap).toContain("k.set(withTiming(0, SEARCH_OUT));");
    expect(swap).toContain("const rise = reduced ? 0 : SEARCH_RISE;");
    expect(swap).toContain("opacity: rootOpacity(k.get()),");
    expect(swap).toContain("opacity: k.get(),");
    expect(swap).toContain("transform: [{ translateY: searchShift.get() + searchLift(k.get(), rise) }],");
  });

  test("it runs on the UI thread: the swap's values, the styles and the list's scroll change in one frame", () => {
    const swap = read("src/ui/SearchSwap.tsx");
    expect(swap).toContain(
      "scheduleOnUI(swapSearch, active, scroll, top, restAt, rootAt, aside, rootShift, searchShift, move, k);",
    );
    const worklet = swap.slice(swap.indexOf("function swapSearch("), swap.indexOf("export interface SearchSwapProps"));
    expect(worklet).toContain('"worklet";');
    // Every swap counts, so going twice to the same place still goes.
    expect(worklet.match(/move\.set\(\{ n: move\.get\(\)\.n \+ 1, to \}\);/g)).toHaveLength(2);
    // The scroll is a reaction to the swap, run with the styles that read the same values: never a frame apart.
    expect(swap).toContain("if (before !== null && to.n !== before.n) scrollTo(scroll, 0, to.to, false);");
    // Where the list is comes from its layout, not from a scroll event that may never have come.
    expect(swap).toContain("return frame && mark ? frame.pageY - mark.pageY : null;");
    expect(swap).toContain("<Animated.View ref={top} collapsable={false} style={styles.top} />");
    // The rules are worklets too.
    expect(read("src/ui/search-swap.ts").match(/"worklet";/g)).toHaveLength(4);
    // React Native measures a scroll against the content it has: the way back goes past the search's content.
    expect(read("src/ui/LargeTitleScreen.tsx").match(/scrollToOverflowEnabled=\{slot !== null\}/g)).toHaveLength(2);
  });

  test("the root's content is never unmounted: set aside, it holds still, takes no touch and hides from VoiceOver", () => {
    const swap = read("src/ui/SearchSwap.tsx");
    expect(swap).toContain("<LivePause paused={active}>{children(rootY)}</LivePause>");
    expect(swap).not.toMatch(/\{active \? null :/);
    expect(swap).toContain('pointerEvents={active ? "none" : "auto"}');
    expect(swap).toContain("accessibilityElementsHidden={active}");
    expect(swap).toContain('importantForAccessibility={active ? "no-hide-descendants" : "auto"}');
    // Set aside, it holds where the root was: its title and art don't move as the list goes to the search's top.
    expect(swap).toContain("useDerivedValue(() => (aside.get() ? rootAt.get() - restAt.get() : live.get()))");
    // The search's content leaves the tree once faded, as it last was (a close clears the words first).
    expect(swap).toContain("if (gone && before === false) scheduleOnRN(hide);");
    expect(swap).toContain("if (!latest.current) setShown(false);");
    expect(swap).toContain("{active ? body : lastBody.current}");
    // Neither screen swaps the search's content in for the root's any more.
    expect(read("src/ui/LargeTitleScreen.tsx")).not.toContain("children: slot.body");
  });

  test("the list keeps its refresh control while the search is on, so neither content is remounted as it comes or goes", () => {
    // React Native's ScrollView on iOS renders `{refreshControl}{contentContainer}`, or `{contentContainer}` alone with
    // no refresh control: React matches the unkeyed content by its place, so it keeps its identity (the root's list,
    // where it was scrolled, the swap itself) only while the refresh control's presence holds.
    const children = (control: unknown) => (control === undefined ? ["content"] : ["refresh control", "content"]);
    const own = { refreshing: false, onRefresh: () => {} };
    const search = { refreshing: true, onRefresh: () => {} };
    for (const root of [own, undefined]) expect(children(pullWhileSearching(root, search))).toEqual(children(root));
    // A pull while the search's content is in view asks for the search's results; a root with no pull gets none.
    expect(pullWhileSearching(own, search)).toBe(search);
    expect(pullWhileSearching(undefined, search)).toBeUndefined();
    const shell = read("src/ui/LargeTitleScreen.tsx");
    expect(shell).toContain("pull: pullWhileSearching(base.pull, slot.pull)");
    expect(shell).not.toContain("pull: undefined");
    expect(shell).not.toMatch(/const pull\b/);
    // Each screen's refresh control hangs on its pull alone, never on the search.
    const controls = [...shell.matchAll(/refreshControl=\{([\s\S]*?) : undefined\s*\}/g)].map((m) =>
      (m[1] ?? "").trim(),
    );
    expect(controls).toHaveLength(2);
    for (const control of controls) {
      expect(control.startsWith("pull ?")).toBe(true);
      expect(control).not.toMatch(/searching|slot|active/);
    }
  });

  test("both root screens hold the two contents in the list the bar follows; only the iPhone's toolbar hands a slot", () => {
    const shell = read("src/ui/LargeTitleScreen.tsx");
    const system = shell.slice(
      shell.indexOf("function SystemTitleScreen("),
      shell.indexOf("function DrawnTitleScreen("),
    );
    expect(system).toContain("<SearchSwap active={searching} body={slot.body} scroll={list} rest={-headerHeight}>");
    expect(system).toMatch(/\{slot \? \([\s\S]*?\) : \(\s*content\(\)\s*\)\}/);
    const drawn = shell.slice(shell.indexOf("function DrawnTitleScreen("));
    expect(drawn).toContain(
      "<SearchSwap active={searching} body={slot.body} scroll={scroll.ref} rest={-headerHeight} y={y}>",
    );
    expect(drawn).toMatch(/\{slot \? \([\s\S]*?\) : \(\s*root\(y\)\s*\)\}/);
    // The large title drawn in the content follows the root's own scroll, held while it is set aside.
    expect(drawn).toContain("<LargeTitleHead y={at}");
    expect(drawn).toContain("<CoverParallax y={at}");
    // The slot is the iPhone's toolbar's alone; Android, a wide window and iOS before 26 keep the root as it was.
    expect(read("src/features/dock/SectionBar.tsx")).toContain(
      "return useDocked() ? <Docked section={section}>{children}</Docked> : children;",
    );
    // Everything that reads the slot: the tab roots' screen; the Drive, whose own field gives way to the toolbar's; and
    // the team past Chats' end, which stands on the toolbar's glass where the toolbar is.
    const src = join(APP, "src");
    const readers = files(src)
      .filter((file) => readFileSync(file, "utf8").includes("useContext(SearchSlot)"))
      .map((file) => relative(src, file))
      .sort();
    expect(readers).toEqual([
      "features/chats/TeamPeek.tsx",
      "features/drive/DriveScreen.tsx",
      "ui/LargeTitleScreen.tsx",
    ]);
  });

  test("the preview photographs the search open with its bar, and the list back where it was once the search is left", () => {
    const tabs = read("app/preview/(dock)/(tabs)/_layout.tsx");
    const steps = [
      '{ name: "tb-chats-again", ms: 3600, run: () => router.navigate("/preview" as never) },',
      '{ name: "tb-search", ms: 4200, run: () => stage.search?.focus() },',
      '{ name: "tb-typed", ms: 4200, run: () => stage.search?.type("relatório de vendas") },',
      '{ name: "tb-left", ms: 3600, run: () => stage.search?.cancel() },',
      '{ name: "tb-chats-end", ms: 3600, run: () => stage.scroll?.current?.scrollToEnd({ animated: false }) },',
      '{ name: "tb-search-end", ms: 4200, run: () => stage.search?.focus() },',
      '{ name: "tb-left-end", ms: 3600, run: () => stage.search?.cancel() },',
      '{ name: "tb-search-page", ms: 4200, run: () => router.navigate("/preview/search" as never) },',
    ];
    const at = steps.map((step) => tabs.indexOf(step));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // The preview leaves the search by the close's own action, on the app's own screens.
    expect(read("src/features/dock/SectionBar.tsx")).toContain("cancel: end,");
    const screens = read("src/features/preview/PreviewScreens.tsx");
    expect(screens).toContain(
      'return stage.v === "toolbar" ? <SectionRoot section={section}>{screen}</SectionRoot> : screen;',
    );
    // Its lists are built as the app's roots' are, so a swap that remounted the root's content in the app would do so
    // in the pictures too: each has a pull (the refresh control beside the content), and the lead is Conversas, with
    // its sky behind the bar and the place under its title.
    expect(screens).toContain("const pull = usePullRefresh(NOTHING_TO_READ);");
    expect(screens).toMatch(/<LargeTitleScreen\s+title=\{title\}\s+pull=\{pull\}/);
    expect(screens).toContain("backdrop: <GreetingSky />,");
    expect(screens).toContain("below: <Greeting />,");
    const chats = read("src/features/chats/ChatsScreen.tsx");
    expect(chats).toContain("backdrop={empty || failed ? undefined : <GreetingSky />}");
    expect(chats).toContain("below={empty || failed ? undefined : <Greeting after={ask} />}");
    expect(chats).toContain("pull={pull}");
  });
});
