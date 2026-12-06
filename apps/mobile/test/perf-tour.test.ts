import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DOCK_HREF, MENU_SECTIONS } from "../src/features/dock/logic";
import { tourSteps } from "../src/lib/perf-tour";

const src = (path: string) => readFileSync(join(import.meta.dir, "..", path), "utf8");

describe("the measuring walk (`-perfTour <conversation id>`)", () => {
  test("where the tab bar shows, the places are tab switches, as they were", () => {
    const steps = tourSteps(false);
    expect(steps.map((s) => s.name)).toEqual([
      "openChat1",
      "back1",
      "openChat2",
      "back2",
      "tab.agents",
      "tab.activity",
      "tab.drive",
      "tab.chats",
      "tab.agents2",
      "tab.chats2",
      "openChat3",
      "back3",
    ]);
    expect(steps.filter((s) => s.go === "tab").map((s) => (s.go === "tab" ? s.href : null))).toEqual([
      DOCK_HREF.agents,
      DOCK_HREF.activity,
      DOCK_HREF.drive,
      "/",
      DOCK_HREF.agents,
      "/",
    ]);
    expect(steps.some((s) => s.go === "sheet")).toBe(false);
  });

  test("on the iPhone's toolbar each section's sheet opens and closes with back, under sheet.* names", () => {
    const steps = tourSteps(true);
    expect(steps.map((s) => s.name)).toEqual([
      "openChat1",
      "back1",
      "openChat2",
      "back2",
      "sheet.agents",
      "sheet.agents.back",
      "sheet.activity",
      "sheet.activity.back",
      "sheet.drive",
      "sheet.drive.back",
      "sheet.agents2",
      "sheet.agents2.back",
      "openChat3",
      "back3",
    ]);
    // No tab switch: there a link to a section's tab opens its sheet, so a tab.* number measured a sheet.
    expect(steps.some((s) => s.go === "tab" || s.name.startsWith("tab."))).toBe(false);
    // The same places in the same order, each menu section among them; each sheet closed with back right after it
    // opened, so the next opens over Chats and the conversation's steps start from it.
    const opened = steps.flatMap((s) => (s.go === "sheet" ? [s.section] : []));
    expect(opened).toEqual(["agents", "activity", "drive", "agents"]);
    for (const section of MENU_SECTIONS) expect(opened).toContain(section);
    steps.forEach((step, at) => {
      if (step.go === "sheet") expect(steps[at + 1]).toEqual({ name: `${step.name}.back`, go: "back" });
    });
  });

  test("the walk reads the layout as it starts, opens a sheet as the toolbar's menu does, and goes back", () => {
    const watch = src("src/lib/perf-watch.ts");
    expect(watch).toContain("const steps = tourSteps(isDocked()).map(");
    expect(watch).toContain("else openSectionSheet(step.section);");
    expect(watch).toContain('else if (step.go === "back") router.back();');
    expect(watch).toContain('else if (step.go === "tab") router.navigate(step.href as never);');
    expect(watch).toContain(
      'const WATCH_MS: Record<TourStep["go"], number> = { chat: 2000, back: 1200, tab: 1200, sheet: 2000 };',
    );
    // Nothing of the old fixed list of tab switches is left.
    expect(watch).not.toContain('tab("agents", "/agents")');
    // The toolbar's menu opens a sheet the same way; a root carries the toolbar while it is mounted docked.
    expect(src("src/features/dock/SectionBar.tsx")).toContain("openSectionSheet(to, base);");
    expect(src("src/features/dock/SectionSheet.tsx")).toContain("useEffect(holdDocked, []);");
  });
});
