import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * A pushed screen's title and its line (the step, the board, the plan, who sent a file) stand together in the bar,
 * centred: the navigator's bar has no subtitle, so `PushedHeader` draws both as its title (the navigator's own
 * `headerTitle`), kept clear of the wider side so the bar never pushes them against the back button.
 */
const APP = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(APP, path), "utf8");

test("PushedHeader puts nothing in the screen, only its options", () => {
  // The navigator finds a screen's list through the screen's first children (to fold a large title, to turn the bar
  // to glass as the list scrolls under it): a view of the header placed there hid the list from it, and large titles
  // stayed open over the lists.
  const parts = read("src/features/shared/parts.tsx");
  const header = parts.slice(parts.indexOf("function NativeHeader({"), parts.indexOf("const titleSide ="));
  expect(header).toContain("  return <Stack.Screen options={options} />;\n}");
  expect(header.match(/return /g)?.length).toBe(1);
  // In a pane (ADR 0212) the bar is the pane's own, set the same way: still nothing in the screen.
  expect(parts).toContain("return usePane() ? <PaneHeader {...props} /> : <NativeHeader {...props} />;");
  const pane = parts.slice(parts.indexOf("function PaneHeader({"), parts.indexOf("function NativeHeader({"));
  expect(pane).toContain("usePaneHeader({");
  expect(pane).toContain("  return null;\n}");
  expect(pane).not.toContain("Stack.Screen");
});

test("a title's line is drawn with it, kept clear of the wider side so the bar centres both", () => {
  const parts = read("src/features/shared/parts.tsx");
  expect(parts).toContain('const custom = (title != null && typeof title !== "string") || line !== undefined;');
  expect(parts).toContain("side={line !== undefined ? titleSide(word, rightCount) : word !== null ? 100 : 75}");
});

test("a title in words is always the system's own, however long and whatever stands on the right", () => {
  const parts = read("src/features/shared/parts.tsx");
  // A file's long name beside "Share" and "…" is laid out and cut by the system, as on every other pushed screen;
  // only a view, or words with a line under them, are drawn by us.
  expect(parts).toMatch(/headerTitle: custom\n\s+\? \(\) => \(\n\s+<HeaderTitle[\s\S]*?\n\s+: text,/);
  expect(parts).not.toContain("LeadingTitle");
  expect(parts).not.toContain("titleFitsCentred");
});

test("a settings page keeps the system's title alone in its bar and says its line at the top of the page", () => {
  // A drawn title with a line under it floated over the content scrolling under the bar (a skill's page).
  const parts = read("src/features/settings/parts.tsx");
  const page = parts.slice(parts.indexOf("function CompactPage({"), parts.indexOf("export function useUnsavedGuard"));
  expect(page).toMatch(/<PushedHeader\s+title=\{title\}\s+solid=\{false\}\s+grouped/);
  expect(page).not.toContain("subtitle={subtitle}");
  expect(page).toMatch(/\{subtitle \? \(\s+<Text variant="footnote" tone="muted" style=\{styles\.line\}>/);
});

test("the screens hand their line to the bar", () => {
  expect(read("src/features/dashboards/ShareScreen.tsx")).toContain("subtitle={board.title}");
  expect(read("src/features/dashboards/OrganizeScreen.tsx")).toContain(
    'subtitle={home ? t("dashboards.home") : board.title}',
  );
  expect(read("src/features/usage/UsageAccountScreen.tsx")).toContain("subtitle={subtitle || undefined}");
  // A live file: "Read-only", or a lasting dropped connection, in the warning's colour where the app draws it.
  const live = read("src/features/live-files/shared/LiveBar.tsx");
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the bar's source
  expect(live).toContain("subtitle={status ? t(`mobile.live.status.${status}`) : undefined}");
  expect(live).toContain('subtitleColor={status === "readOnly" ? c.faint : c.warn}');
});

test("General saves as a control moves, as the system's settings do: no Saved flashing under the title", () => {
  const general = read("src/features/settings/GeneralScreen.tsx");
  expect(general).not.toContain("subtitle=");
  expect(general).not.toContain("SAVED_MS");
  // A screen reader still hears that the change stuck.
  expect(general).toContain('onSuccess: () => AccessibilityInfo.announceForAccessibility(t("settings.savedShort")),');
});
