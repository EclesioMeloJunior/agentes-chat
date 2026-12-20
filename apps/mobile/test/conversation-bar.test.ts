import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { workAuraWidth } from "@agenteschat/ui/agent/aura";

/*
 * The conversation's bar (ADR 0128 addenda of 2026-12-02 and 2026-12-05): "…" alone outside a pane, a menu with what
 * had a button of its own first, or, with nothing but options (a person's DM, a thread), the app's sheet as before. On
 * iOS the system's back button and the pill in the middle of the screen; on Android Material's title at the bar's
 * start and "⋮" with Material's menu. In a pane's bar (ADR 0212) the buttons stay as they were.
 */
const src = (file: string) => readFileSync(join(import.meta.dir, "../src", file), "utf8");
const body = (source: string, start: string, end: string) => {
  const from = source.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  return source.slice(from, source.indexOf(end, from + start.length));
};

describe("iOS's conversation bar: back · pill · '…', whatever the conversation", () => {
  const header = src("features/chat/screen/ChatHeader.tsx");

  test("outside a pane '…' alone on both platforms, iOS's pill in the centred room; a pane keeps its buttons", () => {
    expect(header).toContain("const menuBar = pane === null;");
    expect(header).toContain("const centred = IOS && menuBar;");
    expect(header).toContain("const sides = centred ? (layout.sides ?? undefined) : undefined;");
    // A DM's, a channel's (and a personal group conversation's) and a thread's pill alike.
    expect(header.match(/ {10}sides=\{sides\}/g)).toHaveLength(3);
    // One bar component whatever it lists, so the pill isn't made anew as a thread or a code session loads.
    expect(header).toMatch(/\{menuBar \? \(\s*<MenuBar\s/);
    // The drawn counts stay on a pane's bar only: outside one they are rows of "…"'s menu, on Android too.
    expect(header).toContain("hasBar && !menuBar && (tasksButton || queueButton) ? (");
    const pills = src("features/chat/screen/pills.tsx");
    // Every pill hands the bar's sides on (`PillHands`), the room `HeaderPill` takes from them.
    expect(body(pills, "interface PillHands {", "\n}\n")).toContain(
      "sides?: { left: number; right: number } | undefined;",
    );
    expect(src("features/chat/HeaderPill.tsx")).toContain(
      "centredRoom(screen - inset.left - inset.right, sides.left, sides.right, LIQUID)",
    );
  });

  test("'…' is the system's menu: what had a button first, then the options its sheet lists, or a session's own", () => {
    const bar = body(header, "export function MenuBar(", "\n}\n");
    // The options' rows only where the menu lists them: with something that had a button, and no session's own menu.
    expect(bar).toContain("const lists = work.length > 0 && !session;");
    expect(bar).toContain('useThreadOptionRows(lists && options.kind === "thread" ? options : null)');
    expect(bar).toContain('useChannelOptionRows(lists && options.kind === "conversation" ? options : null)');
    expect(bar).toContain('session.map((m) => ({ ...m, section: "session" }))');
    expect(bar).toContain("const more = moreMenu({ t, label, work, options: listed, waiting, onPress });");
    expect(bar).toContain("{...(shown ? { actions: [more] } : {})}");
    // What had a button: the agent's tasks (whatever their count, in its DM) and its computer (or its line), a
    // channel's search, a session's computer.
    expect(header).toContain("agentDm: Boolean(dmAgentId && member && !isThread),");
    expect(header).toContain("search: Boolean(searchPlace && !dm),");
    expect(header).toContain("computer: Boolean((dmAgentId && !isThread && computerWords) || codeComputer),");
    expect(header).toContain("if (queueMachineId) openQueue(queueMachineId, dmComputer);");
    // "…" carries what waits on the reader; the menu's computer row says how it stands for people, asked for only
    // there.
    expect(header).toContain("waiting={layout.moreBadge}");
    expect(header).toContain("onLine={menuBar ? setComputerLine : undefined}");
    expect(header).toContain("onLine={menuBar ? setCodeComputerLine : undefined}");
    expect(header).toContain("you: agentTasks?.you ?? 0,");
  });

  test("a person's DM and a thread keep '…' as the app's sheet: its title, a person's status, what each choice does", () => {
    // Nothing to list but options: "…" has no menu, and opens the sheet (`openOptions`).
    expect(src("features/chat/bar-layout.ts")).toContain("...(menu.length > 0 ? { menu } : {}),");
    expect(header).toContain("onPress={codeMore?.onPress ?? openOptions}");
    // The sheet still says how the person of a DM appears, under its title.
    expect(src("features/chat/screen/useConversationActions.tsx")).toContain(
      "about={personDm ? <PersonStatusCard userId={personDm} /> : undefined}",
    );
  });

  test("the menu's words leave out what comes and goes with each reply, and its rows keep their places", () => {
    // The computer says how it stands only while someone is needed there or holds it, or it can't be used.
    const computer = src("features/chat/DmComputerButton.tsx");
    expect(computer).toContain("standing: computerStanding(t, entry, words),");
    expect(computer).toContain("return { label, line: entry.standing };");
    // The agent's tasks: only what waits on the reader, never how many there are or work.
    const layout = src("features/chat/bar-layout.ts");
    expect(layout).toContain('...(words.you > 0 ? { sub: t("taskManager.waiting", { count: words.you }) } : {}),');
    expect(layout).not.toContain('t("taskManager.tasks"');
    expect(layout).not.toContain('t("taskManager.working"');
    expect(layout).toContain('...(facts.agentDm ? (["tasks"] as const) : []),');
  });

  test("the sheet and the menu list a conversation's options from one list, so both offer the same", () => {
    const sheets = src("features/chat/sheets.tsx");
    expect(sheets).toContain("const [first, second] = useThreadOptionRows(of);");
    expect(sheets).toContain("<ActionList items={first.map(sheetItem)} />");
    expect(sheets).toContain("<ActionList items={second.map(sheetItem)} />");
    expect(sheets).toContain("const rows = useChannelOptionRows(of);");
    expect(sheets).toContain("<ActionList items={rows.map(sheetItem)} />");
    // A row in the system's menu: its symbol, what it holds under it (never what it does), its checkmark.
    const item = body(sheets, "export const optionMenuItem = ", "});");
    expect(item).toContain("...(row.sub ? { sub: row.sub } : {}),");
    expect(item).not.toContain("hint");
    const actions = src("features/chat/screen/useConversationActions.tsx");
    expect(actions).toContain('options.kind === "thread"');
    expect(actions).toContain("onMembers={options.onMembers}");
    expect(actions).toContain("onSearch={options.onSearch}");
  });
});

describe("a bar button's count and its menu's rows", () => {
  const bar = src("ui/headerActions.tsx");

  test("a count only where the bar draws one (iOS 26 and Android): before iOS 26 the menu's rows say it", () => {
    expect(bar).toContain("const BADGES = !IOS || !needsHeaderBlur(Platform.OS, Platform.Version);");
    expect(bar).toContain("BADGES && badge && badge.count > 0");
    // Amber, never the tab bar's red, and the item has its identifier (it matches the item across a push or a pop;
    // the bar set again makes new items).
    expect(bar).toContain('fill: badge.tone === "amber" ? colors.amberInk : undefined,');
    expect(bar).toContain("...(a.id ? { identifier: a.id } : {}),");
  });

  test("a pick in a menu is the row at its place in the latest menu", () => {
    expect(bar).toContain("const pick = (i: number, j: number) => () => latest.current?.[i]?.menu?.[j]?.onPress();");
  });

  test("a row still being saved shows in the system's menu, not pickable", () => {
    expect(bar).toContain("...(m.disabled ? { disabled: true } : {}),");
  });
});

describe("the agent's face on the pill", () => {
  test("a round face in the pill's curve, its aura round too, and one frame as it and its badge come and go", () => {
    // The face's tile is a circle at the pill's end (its corner half its 32 points), its middle the curve's middle; its
    // aura a circle right outside it (`round`): 16 + 2 from the middle, 4 inside the pill's 22-point curve all along.
    const pill = src("features/chat/HeaderPill.tsx");
    expect(pill).toContain("const PAD_LEFT = (HEIGHT - LEAD) / 2 - BORDER;");
    expect(pill).toContain("export const LEAD_RADIUS = LEAD / 2;");
    expect(pill).toContain("export const LEAD_AURA = LEAD;");
    expect(32 / 2 + workAuraWidth(32)).toBe(44 / 2 - 4);
    const aura = src("agent/AuraFace.tsx");
    expect(aura).toContain("const r = (round ? side / 2 : side * 0.3) + by;");
    expect(aura).not.toContain("auraWithin");
    const pills = src("features/chat/screen/pills.tsx");
    // A person's face and an agent's framed face (the sky in a circle) take the same round corner in the glass pill;
    // on Android's bar both are the app's tile, as tall as the name and its line.
    expect(pills).toContain("const DM_CORNER = ANDROID ? undefined : LEAD_RADIUS;");
    expect(pills.match(/radius=\{DM_CORNER\}/g)?.length).toBeGreaterThanOrEqual(2);
    expect(pills).not.toContain("framed={false}");
    // Sized for the pill on every bar, where the aura comes and goes with each reply and its tasks' work.
    expect(pills).toContain("const DM_AURA = ANDROID ? BAR_FACE : LEAD_AURA;");
    expect(pills).toContain("auraSize={DM_AURA}");
    expect(pills).toContain("const glowing = Boolean(agentId) && (aura || busy);");
    expect(src("features/chat/screen/ChatHeader.tsx")).toContain("const aura = layout.aura;");
    expect(pills).toContain("return <LivePause paused={!inView}>{face}</LivePause>;");
    // A face sized for its aura always stands in its frame, which draws it only while it works (`on`), in both of an
    // agent's faces: no swap of the face for the face in its aura.
    const face = src("features/shared/Face.tsx");
    const frame = face.slice(face.indexOf("function inAura("), face.indexOf("export function AgentFace("));
    expect(frame.match(/<AuraFace /g)).toHaveLength(1);
    expect(face).toContain("return aura || auraSize !== undefined ? (");
    expect(face).toContain("<AuraFace color={color} size={size} side={auraSize} round={round} on={aura}>");
    expect(face.match(/inAura\(face, look\.color, size, aura, auraSize, isRound\(/g)).toHaveLength(2);
    // A round tile is a corner of half its side or more: its aura and its presence badge follow the curve.
    expect(face).toContain(
      "const isRound = (size: number, radius: number | undefined) => radius !== undefined && radius * 2 >= size;",
    );
    expect(src("ui/PresenceBadge.tsx")).toContain("const curve = round ? size * (0.5 - 0.3) * (1 - Math.SQRT1_2) : 0;");
    expect(face).not.toMatch(/aura \? \(\s*<AuraFace/);
    // At work by default: a face in "run" or "think" wears its aura wherever it is drawn.
    expect(face).toContain('aura = mode === "run" || mode === "think",');
    // Its "working" badge gives way to the aura in the same frame.
    expect(face).toContain("keep={auraSize !== undefined}");
    const badge = src("ui/PresenceBadge.tsx");
    expect(badge).toContain("if (!presence && !keep) return <>{children}</>;");
    // Off, the frame draws no aura and runs no clock; the aura keeps its place among the children.
    expect(aura).toContain("const clock = useAuraClock(on && !reduced && !paused);");
    expect(aura.match(/\{on \? \(\s*<Canvas/g)).toHaveLength(1);
  });
});
