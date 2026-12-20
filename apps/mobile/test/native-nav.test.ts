import { afterAll, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import "./app-state";
import { warmTargetOf } from "../src/features/links/warm-target";
import { fullSwipeSide, swipeArmed } from "../src/ui/swipe";

const src = (path: string) => readFileSync(join(import.meta.dir, "..", path), "utf8");

/** What the phone was asked to play, in order. */
const played: string[] = [];
mock.module("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Rigid: "rigid" },
  NotificationFeedbackType: { Success: "success", Warning: "warning", Error: "error" },
  AndroidHaptics: {},
  impactAsync: async (style: string) => void played.push(style),
  selectionAsync: async () => void played.push("selection"),
  notificationAsync: async (type: string) => void played.push(type),
  performAndroidHapticsAsync: async (type: string) => void played.push(type),
}));
const { haptics } = await import("../src/ui/haptics");

describe("a haptic is felt once", () => {
  let now = Date.parse("2026-11-28T12:00:00.000Z");
  const at = (ms: number) => {
    now += ms;
    setSystemTime(new Date(now));
  };
  beforeEach(() => {
    // Far from whatever the test before played.
    at(10_000);
    played.length = 0;
  });
  afterAll(() => setSystemTime());

  test("a toast's success right after the screen's own is one outcome; a tap after a failure goes with it", () => {
    haptics.success();
    at(16);
    haptics.success();
    expect(played).toEqual(["success"]);
    at(1000);
    haptics.error();
    at(20);
    // A toast with no icon reads as done: after a failure it is the same outcome.
    haptics.success();
    haptics.light();
    expect(played).toEqual(["success", "error"]);
  });

  test("a press's tap and its handler's own in the same moment are one touch; a stronger one still plays", () => {
    haptics.light();
    haptics.light();
    haptics.selection();
    expect(played).toEqual(["light"]);
    // The press's tap, then the firm tap of the stop it does.
    haptics.firm();
    expect(played).toEqual(["light", "rigid"]);
    // A hold's own tap after the kit's (`RowPressable`, `PressScale`): one.
    at(1000);
    haptics.medium();
    haptics.light();
    expect(played).toEqual(["light", "rigid", "medium"]);
  });

  test("a tap never hides the outcome that follows it, and taps apart in time all play", () => {
    haptics.light();
    haptics.success();
    expect(played).toEqual(["light", "success"]);
    played.length = 0;
    at(1000);
    // The hold button's ticks, the closest 70 ms apart.
    for (const gap of [0, 190, 150, 120, 90, 70]) {
      at(gap);
      haptics.light();
    }
    expect(played).toHaveLength(6);
  });

  test("every kind checks before it plays, Android's included; a plain tap, felt nowhere there, holds nothing back", () => {
    const source = src("src/ui/haptics.ts");
    for (const kind of ["firm", "medium", "selection", "success", "warning", "error"])
      expect(source).toMatch(
        new RegExp(`  ${kind}: \\(\\) => \\{\\n    if \\(repeats\\("${kind}"\\)\\) return;\\n    if \\(ANDROID\\)`),
      );
    expect(source).toMatch(
      / {2}toggle: \(on: boolean\) => \{\n {4}if \(repeats\("toggle"\)\) return;\n {4}if \(ANDROID\)/,
    );
    // Android plays no plain tap, so it never counts as the touch a second one repeats.
    expect(source).toMatch(/ {2}light: \(\) => \{\n {4}if \(ANDROID\) return;\n {4}if \(repeats\("light"\)\) return;/);
  });

  test("a switch is felt as iOS's selection tick, once with a choice told in the same moment", () => {
    haptics.toggle(true);
    haptics.toggle(false);
    haptics.selection();
    expect(played).toEqual(["selection"]);
    at(1000);
    haptics.toggle(false);
    expect(played).toEqual(["selection", "selection"]);
  });
});

describe("the system's conventions, kept in the kit", () => {
  test("a long press is felt as it takes, on rows and on pressed cards alike", () => {
    expect(src("src/ui/PressScale.tsx")).toMatch(
      /onLongPress: \(e[^)]*\) => \{\s*haptics\.medium\(\);\s*onLongPress\(e\);/,
    );
  });

  test("a full swipe is felt the first time the finger crosses its line, not again when it lets go", () => {
    const swipe = src("src/ui/SwipeRow.tsx");
    expect(swipe).toContain("() => drag.value * toward,");
    let side = 0;
    const ticks: number[] = [];
    for (const distance of [30, 200, 220, 198, 122, 92]) {
      const next = fullSwipeSide(side, 1, distance, 92);
      if (next !== side && next) ticks.push(next);
      side = next;
    }
    expect(ticks).toEqual([1]);
    expect(side).toBe(1);
    expect(fullSwipeSide(side, 1, 85, 92)).toBe(0);
    // One side's reaction never arms or clears the opposite side.
    expect(fullSwipeSide(1, -1, -240, 92)).toBe(1);
    expect(fullSwipeSide(0, -1, -240, 92)).toBe(0);
    expect(fullSwipeSide(0, -1, 210, 92)).toBe(-1);
    expect(fullSwipeSide(-1, -1, -30, 92)).toBe(0);
    expect(swipe).toContain("if (full && side.length === 1) run(side[0], true);");
    expect(swipe).toContain("if (!felt) haptics.light();");
  });

  test("on Android a swipe ticks once as it crosses the line that acts: the system's segment tick, never a plain tap", () => {
    const swipe = src("src/ui/SwipeRow.tsx");
    const behind = swipe.slice(swipe.indexOf("function Behind("), swipe.indexOf("/** The action's color under"));
    let armed = false;
    const ticks: number[] = [];
    for (const distance of [30, 55, 56, 54, 60, 48, 56, 40, 58, 0]) {
      const next = swipeArmed(distance, 56, armed);
      if (next && !armed) ticks.push(distance);
      armed = next;
    }
    expect(ticks).toEqual([56, 58]);
    // A plain tap plays nothing on Android, so the line would pass unfelt.
    expect(behind).not.toContain("haptics.light");
  });

  test("a switch's row is felt as the switch: where it lands on Android, the selection tick on iOS", () => {
    const grouped = src("src/ui/Grouped.tsx");
    expect(grouped).toMatch(
      /if \(toggle !== undefined\) haptics\.toggle\(!toggle\);\s*else haptics\.selection\(\);\s*onPress\(\);/,
    );
    expect(src("src/ui/Toggle.tsx")).toMatch(/haptics\.toggle\(!value\);\s*onChange\(!value\);/);
  });

  test("a choice ticks as it is made; the one already chosen gives nothing", () => {
    // On iOS: Android's lists give a pick no vibration (Material's list items have none).
    expect(src("src/ui/Grouped.tsx")).toContain("(toggle !== undefined || (checked === false && !ANDROID)) && onPress");
    // Android's selectable cards play none (Material's), so the tile ticks on iOS alone.
    expect(src("src/ui/OptionTile.tsx")).toContain("if (!pressed && !ANDROID) haptics.selection();");
    expect(src("src/features/auth/WhereSheet.tsx")).toContain("if (!on) haptics.selection();");
  });
});

describe("a pushed screen's slide has the threads to itself", () => {
  const transition = src("src/ui/transition.tsx");

  test("what waits for the slide comes at its end, at once where nothing slides, and never later than 0.7 s", () => {
    expect(transition).toContain("export const TRANSITION_MAX_MS = 700;");
    expect(transition).toContain('const off = navigation?.addListener("transitionEnd", end);');
    expect(transition).toContain(
      "inPane || arrivesStill(navigation, key, route?.params) || (key !== undefined && hasArrived(key))",
    );
    // The main stack tells every screen's arrival, so a part mounted after it waits for nothing.
    expect(src("app/(app)/(main,sheet)/_layout.tsx")).toContain("if (!e.data?.closing) noteTransitionEnd(route.key);");
  });

  test("only what waited fades in, and not with reduced motion", () => {
    expect(transition).toContain("const [waited] = useState(!done);");
    expect(transition).toContain("if (!fade || !waited || reducedMotion) return children;");
    expect(transition).toContain("<Animated.View entering={FADE_IN}>{children}</Animated.View>");
  });

  test("long lists draw a screenful while they slide in", () => {
    expect(transition).toContain("return done ? Number.POSITIVE_INFINITY : (first ?? screenful);");
    expect(src("src/features/settings/AuditScreen.tsx")).toContain("byDay(rows.slice(0, reveal), when.day)");
    expect(src("src/features/members/MembersPage.tsx")).toContain("{sorted.slice(0, reveal).map((m) => (");
    expect(src("src/features/issues/IssuesScreen.tsx")).toContain("return row > reveal ? null : (");
    const profile = src("src/features/agents/AgentProfileScreen.tsx");
    expect(profile).toContain("{did.slice(0, reveal).map((l) => (");
    expect(profile).toContain("{learned.people.slice(0, reveal).map(memoryRow)}");
  });

  test("a task's activity comes after its push, read from the start", () => {
    const issue = src("src/features/issues/IssueScreen.tsx");
    expect(issue).toMatch(/<AfterTransition fade>\s*<IssueActivityFeed issue=\{i\} \/>\s*<\/AfterTransition>/);
    expect(issue).toContain("queryKey: keys.issueActivity(orgId, taskId),");
  });
});

describe("the finger landing asks for what a row opens", () => {
  test("the app's hrefs name what their screens read first", () => {
    expect(warmTargetOf("/chat/c1")).toEqual({ kind: "chat", channelId: "c1", threadId: null });
    expect(warmTargetOf("/chat/c1?thread=t1&m=m1")).toEqual({ kind: "chat", channelId: "c1", threadId: "t1" });
    expect(warmTargetOf("/chat/c1?m=m1")).toEqual({ kind: "chat", channelId: "c1", threadId: null });
    expect(warmTargetOf("/chat/c1?thread=c1")).toEqual({ kind: "chat", channelId: "c1", threadId: null });
    expect(warmTargetOf("/agent/a1")).toEqual({ kind: "agent", agentId: "a1" });
    expect(warmTargetOf("/approval/p1")).toEqual({ kind: "approval", approvalId: "p1" });
    expect(warmTargetOf("/issues/42?m=m1")).toEqual({ kind: "issue", number: 42 });
    for (const other of [null, "", "/issues", "/issues/x", "/routines/r1", "/connectors", "/chat/"])
      expect(warmTargetOf(other)).toBeNull();
  });

  test("on touch-down: the inbox, the agents, the search results", () => {
    const inbox = src("src/features/activity/ActivityScreen.tsx");
    expect(inbox.match(/onTouchStart=\{href \? \(\) => warm\(href\) : undefined\}/g)).toHaveLength(2);
    expect(inbox).toMatch(/onTouchStart=\{\(\) => warm\(`\/approval\/\$\{a\.id\}`\)\}/);
    // An agent's row warms its page when the tap opens its page; a tap that opens its DM warms nothing here.
    expect(src("src/features/agents/AgentsScreen.tsx")).toContain(
      "onTouchStart={opener || !startsDm(org, a) ? () => warm(`/agent/${a.id}`) : undefined}",
    );
    expect(src("src/features/shared/parts.tsx")).toContain("onTouchStart={it.onWarm}");
    expect(src("src/features/search/SearchResults.tsx").match(/onWarm: \(\) => warm\(/g)).toHaveLength(5);
  });
});
