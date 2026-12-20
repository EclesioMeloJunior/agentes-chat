import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TOOLBAR_TOP } from "../../src/ui/toolbar-glass";

const APP = join(import.meta.dir, "../..");
const REPO = join(APP, "../..");
const read = (path: string) => readFileSync(join(APP, path), "utf8");
const root = (path: string) => readFileSync(join(REPO, path), "utf8");

describe("a light fade under the iPhone's bottom toolbar (iOS 26)", () => {
  test("the list is each docked root's first view, so the chain reaches it; the toolbar and the foot come after it", () => {
    // The root's screen first, then the search field's options and the toolbar's host (a 1×1 view of its own).
    const bar = read("src/features/dock/SectionBar.tsx");
    expect(bar.lastIndexOf("{children}")).toBeGreaterThan(-1);
    expect(bar.lastIndexOf("{children}")).toBeLessThan(bar.indexOf('<Stack.Toolbar placement="bottom">'));
    const shell = read("src/ui/LargeTitleScreen.tsx");
    const system = shell.slice(
      shell.indexOf("function SystemTitleScreen("),
      shell.indexOf("function DrawnTitleScreen("),
    );
    const drawn = shell.slice(shell.indexOf("function DrawnTitleScreen("), shell.indexOf("function KeyboardRoom("));
    // Agents, Inbox, Drive and the search's own page: the scroll view straight away (the options and the pause draw
    // no view).
    expect(system).toMatch(
      /return \(\s*<>\s*<Stack\.Screen options=\{options\} \/>\s*<LivePause paused=\{!focused\}>\s*<Animated\.ScrollView\b/,
    );
    // Chats, its title drawn over the sky: the scroll view first in the screen's view.
    expect(drawn).toMatch(
      /<View style=\{\[styles\.screen, \{ backgroundColor: grouped \? colors\.grouped : colors\.bg \}\]\}>\s*\{pane \? null : <Stack\.Screen options=\{options\} \/>\}\s*<TitleFocus>\s*<Animated\.ScrollView\b/,
    );
    expect(drawn).toContain("return <LivePause paused={!focused && away}>{children}</LivePause>;");
    // What stands at the foot (the team past the end, the work line's capsule over the toolbar) is laid after it.
    expect(system.indexOf("</Animated.ScrollView>")).toBeLessThan(system.indexOf("{searching ? null : foot?.node}"));
    expect(drawn.indexOf("</Animated.ScrollView>")).toBeLessThan(drawn.indexOf("{pastEnd?.(scroll.ref)}"));
    expect(drawn.indexOf("</Animated.ScrollView>")).toBeLessThan(drawn.indexOf("{searching ? null : foot?.node}"));
    // The search answers inside the same scroll view (`SearchSwap`, beside the root's own content), so the edge stays on
    // it while the search is on.
    expect(shell.match(/<SearchSwap active=\{searching\} body=\{slot\.body\}/g)).toHaveLength(2);
  });

  test("a root that carries the toolbar lays a light fade over the list's foot, in the screen's own color", () => {
    const shell = read("src/ui/LargeTitleScreen.tsx");
    // Both title screens, only where the toolbar is (its search slot), after the list and before the foot's capsule.
    const fade = "{slot ? <ToolbarFade color={grouped ? colors.grouped : colors.bg} /> : null}";
    expect(shell.split(fade)).toHaveLength(3);
    const foot = "{searching ? null : foot?.node}";
    expect(shell.indexOf(fade)).toBeLessThan(shell.indexOf(foot));
    expect(shell.lastIndexOf(fade)).toBeLessThan(shell.lastIndexOf(foot));
    expect(shell.lastIndexOf("</Animated.ScrollView>")).toBeLessThan(shell.lastIndexOf(fade));
    // Chats: the team standing past the list's end is drawn over the fade, so the agents at the foot stay whole.
    expect(shell.lastIndexOf(fade)).toBeLessThan(shell.indexOf("{pastEnd?.(scroll.ref)}"));
    const own = read("src/ui/ToolbarFade.tsx");
    // Never in the way of a touch, from the screen's foot up past the toolbar's glass, lighter at its top: 26 over the
    // glass's top, by the number everything at the toolbar stands on (`toolbar-glass`), from the screen's bottom edge
    // as the system places the toolbar: 102 over it, as it stood with a home indicator (68 over its 34), and now also
    // on the iPhone SE (no bottom inset), where 68 over the inset stopped under the glass's top.
    expect(own).toContain('pointerEvents="none"');
    expect(own).toContain("export const TOOLBAR_FADE = TOOLBAR_TOP + 26;");
    expect(TOOLBAR_TOP + 26).toBe(102);
    expect(TOOLBAR_TOP + 26).toBe(34 + 68);
    expect(own).toContain("const ALPHAS = [0, 0.62, 0.9] as const;");
    expect(own).toContain("style={styles.fade}");
    expect(own).toContain('fade: { position: "absolute", left: 0, right: 0, bottom: 0, height: TOOLBAR_FADE },');
    expect(own).not.toContain("useSafeAreaInsets");
  });

  test("no native change for it: iOS drew no soft edge under this toolbar, even with the list named to it", () => {
    // Told the list as the bottom edge's scroll view (a react-native-screens patch), iOS 26 still left the rows sharp
    // in the Simulator's pictures; the patch went back to what it was.
    const patch = root("patches/react-native-screens@4.30.0.patch");
    expect(patch).not.toContain("setContentScrollView");
    expect(patch).not.toContain("setToolbarItems");
  });

  test("the preview's toolbar walk pictures it: a long list at rest under the toolbar, first as Chats", () => {
    const layout = read("app/preview/(dock)/(tabs)/_layout.tsx");
    const walk = layout.slice(layout.indexOf("toolbar: ["), layout.indexOf("],", layout.indexOf("toolbar: [")));
    // Its first step rests on Chats as it opens; Agents comes later in the walk.
    expect(walk).toMatch(/^toolbar: \[\s*\{ name: "tb-chats", ms: \d+ \},/);
    expect(walk).toContain('name: "tb-agents"');
    // Chats' 24 rows with the title drawn, as the app's; Agents' 30 under the system's large title.
    expect(read("app/preview/(dock)/(tabs)/(chats)/index.tsx")).toContain(
      '<PreviewRows title="Conversas" count={24} lead section="chats" />',
    );
    expect(read("app/preview/(dock)/(tabs)/agents/index.tsx")).toContain(
      '<PreviewRows title="Agentes" count={30} section="agents" />',
    );
    // Each preview root sits in the app's own root with its toolbar, over the real large-title screen.
    const rows = read("src/features/preview/PreviewScreens.tsx");
    expect(rows).toContain(
      'return stage.v === "toolbar" ? <SectionRoot section={section}>{screen}</SectionRoot> : screen;',
    );
    expect(rows).toContain("drawnTitle: true,");
  });
});
