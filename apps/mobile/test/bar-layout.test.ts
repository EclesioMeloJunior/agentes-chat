import { describe, expect, test } from "bun:test";
import type { BrowserHandoff } from "@agenteschat/client";
import { type AgentComputerFacts, type EntryWords, entryState } from "@agenteschat/client/lib/agent-computer";
import {
  BAR_VARIANTS,
  type BarFacts,
  barLayout,
  computerStanding,
  isBarVariant,
  moreMenu,
  ONE_A_SIDE,
  STANDING,
  workRows,
} from "../src/features/chat/bar-layout";
import { centredRoom, PILL_MIN } from "../src/features/chat/pill-room";
import { translator } from "./features/fixtures";

/*
 * A conversation's bar on iOS (`barLayout`): the back button, the pill and "…", one item a side, so UIKit centres the
 * pill (`centredRoom`); what had a button of its own leads "…"'s menu, each saying what stays until someone acts
 * (`workRows`), and "…" carries what waits on the reader (`moreMenu`). The bar before it (`today`) is kept for the
 * preview to compare.
 */

/** An agent's DM: four tasks in line, a computer free. */
const REST: BarFacts = { agentDm: true, tasks: 4, working: 0, you: 0, queue: 0, computer: true };
const PHONES = [375, 390, 393, 402, 420, 440];
const noop = () => {};
const PRESSES = { search: noop, tasks: noop, computer: noop, queue: noop };

describe("a conversation's bar on iOS: back · pill · '…'", () => {
  test("one item a side whatever the conversation has, so the pill gets the centred room on every phone", () => {
    const facts: BarFacts[] = [
      REST,
      { ...REST, working: 2, you: 1, queue: 3 },
      { ...REST, tasks: 0 },
      { ...REST, computer: false },
      { tasks: 0, working: 0, you: 0, queue: 0, computer: false },
      { tasks: 0, working: 0, you: 0, queue: 4, computer: false, search: true },
    ];
    for (const f of facts) expect(barLayout("menu", f).sides).toEqual(ONE_A_SIDE);
    // Room for a face, a name and its line whole on every phone, never under the pill's face and a few letters.
    const rooms = PHONES.map((w) => centredRoom(w, ONE_A_SIDE.left, ONE_A_SIDE.right));
    expect(rooms).toEqual([203, 218, 221, 230, 248, 268]);
    expect(rooms.every((room) => room >= PILL_MIN)).toBe(true);
  });

  test("'…' lists first what has no room on the bar: a channel's search, the agent's tasks, its computer", () => {
    expect(barLayout("menu", REST)).toEqual({
      lead: [],
      right: [],
      menu: ["tasks", "computer"],
      systemMenu: true,
      moreBadge: 0,
      sides: ONE_A_SIDE,
      extraActions: 0,
      aura: false,
    });
    // Turns waiting for a computer the person may not open: its line still leads the menu (the line's sheet).
    expect(barLayout("menu", { ...REST, tasks: 0, computer: false, queue: 3 }).menu).toEqual(["tasks", "computer"]);
    // A channel: its search, then its computer's line while turns wait.
    expect(barLayout("menu", { tasks: 0, working: 0, you: 0, queue: 2, computer: false, search: true }).menu).toEqual([
      "search",
      "computer",
    ]);
    // A person's DM, a thread: nothing but the options.
    expect(barLayout("menu", { tasks: 0, working: 0, you: 0, queue: 0, computer: false }).menu).toEqual([]);
  });

  test("the rows keep their places as a reply starts and ends, so a pick lands on the row it showed", () => {
    // A reply is a task while it runs: the agent's tasks keep their row with none, one or many, working or not.
    const shapes = [0, 1, 4].flatMap((tasks) =>
      [0, 1].map((working) => barLayout("menu", { ...REST, tasks, working: Math.min(working, tasks) }).menu),
    );
    for (const menu of shapes) expect(menu).toEqual(["tasks", "computer"]);
    // The one row that may come and go (a computer's line the reader may not open otherwise) stands last, so no
    // other row moves: a channel's search and an agent's tasks keep the first place.
    const lineOnly = { ...REST, computer: false };
    expect(barLayout("menu", lineOnly).menu).toEqual(["tasks"]);
    expect(barLayout("menu", { ...lineOnly, queue: 2 }).menu).toEqual(["tasks", "computer"]);
    const channel: BarFacts = { tasks: 0, working: 0, you: 0, queue: 0, computer: false, search: true };
    expect(barLayout("menu", channel).menu).toEqual(["search"]);
    expect(barLayout("menu", { ...channel, queue: 1 }).menu).toEqual(["search", "computer"]);
  });

  test("only what waits on the reader rides on '…' (in amber); work shows as the ring on the face", () => {
    expect(barLayout("menu", { ...REST, you: 1 }).moreBadge).toBe(1);
    expect(barLayout("menu", { ...REST, working: 1 })).toMatchObject({ moreBadge: 0, aura: true });
    // Turns waiting for the computer wait on no person: said in the menu, not on "…".
    expect(barLayout("menu", { ...REST, queue: 3 })).toMatchObject({ moreBadge: 0, aura: false });
  });
});

describe("the bar before it, kept for the preview to compare", () => {
  test("today: the drawn tasks first in the right group, then the computer and '…'; the pill beside them", () => {
    expect(barLayout("today", REST)).toEqual({
      lead: ["tasks"],
      right: ["computer"],
      menu: [],
      systemMenu: false,
      moreBadge: 0,
      sides: null,
      extraActions: 1,
      aura: false,
    });
    // Turns waiting for the computer: its line takes the computer's place.
    expect(barLayout("today", { ...REST, tasks: 0, queue: 3 })).toMatchObject({
      lead: ["queue"],
      right: [],
      extraActions: 0,
    });
    // Tasks and turns waiting at once: both drawn counts side by side.
    expect(barLayout("today", { ...REST, queue: 3 }).lead).toEqual(["tasks", "queue"]);
    // A task at work: the face wears its aura on this bar too, the tasks' count beside it with no orbit of its own.
    expect(barLayout("today", { ...REST, working: 1 }).aura).toBe(true);
  });

  test("a link's layout is one of the two, the bar's own by default in the preview", () => {
    expect(BAR_VARIANTS).toEqual(["today", "menu"]);
    expect(BAR_VARIANTS.every(isBarVariant)).toBe(true);
    for (const gone of ["two", "split", undefined]) expect(isBarVariant(gone)).toBe(false);
  });
});

describe("'…''s menu", () => {
  test("what had a button leads it, each in the person's words under its name, in a section of its own", async () => {
    const t = await translator("en");
    const words = { agent: "Atlas", you: 1, computer: t("agentComputer.status.you"), queue: 0 };
    const rows = workRows(t, ["search", "tasks", "computer"], words, PRESSES);
    expect(rows.map((r) => [r.label, r.sub ?? null, r.sf, r.section])).toEqual([
      ["Search in this conversation", null, "magnifyingglass", "work"],
      ["Tasks of Atlas", "1 waits for you", "checklist", "work"],
      ["Computer", "You're using it", "laptopcomputer", "work"],
    ]);
    // While turns wait for the computer its row is the line, which opens the line's sheet (the way on to it inside),
    // and still says how the computer stands for people, so a screen reader hears both.
    let opened = "";
    const line = workRows(t, ["computer"], { ...words, queue: 3 }, { ...PRESSES, queue: () => (opened = "line") });
    expect(line.map((r) => [r.label, r.sub])).toEqual([["Computer", "3 in line · You're using it"]]);
    line[0]?.onPress();
    expect(opened).toBe("line");
    expect(workRows(t, ["computer"], { ...words, computer: null, queue: 3 }, PRESSES)[0]?.sub).toBe("3 in line");
  });

  test("its words don't change as a reply starts or ends: nothing of how many tasks there are or work", async () => {
    const t = await translator("en");
    // The agent at work or not, its computer free or busy, its tasks many or none: the computer says nothing then
    // (`STANDING` gives it no line) and the tasks only what waits on the reader.
    const calm = workRows(t, ["tasks", "computer"], { agent: "Atlas", you: 0, computer: null, queue: 0 }, PRESSES);
    expect(calm.map((r) => [r.label, r.sub ?? null])).toEqual([
      ["Tasks of Atlas", null],
      ["Computer", null],
    ]);
    const pt = await translator("pt-BR");
    expect(workRows(pt, ["tasks"], { agent: "Atlas", you: 2, computer: null, queue: 0 }, PRESSES)[0]?.sub).toBe(
      pt("taskManager.waiting", { count: 2 }),
    );
  });

  test("'…' has its identifier, carries what waits on the reader in amber and says it to a screen reader", async () => {
    const t = await translator("en");
    const work = workRows(t, ["tasks"], { agent: "Atlas", you: 1, computer: null, queue: 0 }, PRESSES);
    const more = moreMenu({ t, label: "Options", work, options: [], waiting: 1, onPress: noop });
    expect(more).toMatchObject({
      id: "more",
      sf: "ellipsis",
      label: "Options",
      badge: { count: 1, tone: "amber" },
      accessibilityLabel: "Options, 1 waits for you",
    });
    expect(more.menu?.map((m) => m.label)).toEqual(["Tasks of Atlas"]);
    // Nothing waits: no badge, its own name.
    const calm = moreMenu({ t, label: "Options", work, options: [], waiting: 0, onPress: noop });
    expect(calm.badge).toBeUndefined();
    expect(calm.accessibilityLabel).toBeUndefined();
  });

  test("with nothing to list (a person's DM, a thread) '…' is no menu: it opens the app's sheet", async () => {
    const t = await translator("en");
    let opened = false;
    const sheet = moreMenu({ t, label: "Options", work: [], options: [], waiting: 0, onPress: () => (opened = true) });
    expect(sheet.menu).toBeUndefined();
    sheet.onPress();
    expect(opened).toBe(true);
  });
});

describe("how the computer stands, under '…''s 'Computer'", () => {
  const NOW = Date.parse("2026-10-24T21:05:00.000Z");
  const MACHINE = { name: "Workspace computer", online: true, lastSeenAt: "2026-10-24T14:05:00.000Z", paused: null };
  /** The workspace's own computer, its screen and browser ready, nothing going on. */
  const facts = (over: Partial<AgentComputerFacts> = {}): AgentComputerFacts => ({
    edition: "cloud",
    held: false,
    setup: null,
    machine: MACHINE,
    desktop: { available: true, reason: null },
    browser: true,
    browserGranted: true,
    handoff: null,
    userId: "me",
    working: false,
    ...over,
  });
  const request = (over: Partial<BrowserHandoff> = {}): BrowserHandoff => ({
    id: "h1",
    agentId: "agent",
    runId: "r1",
    machineId: "m1",
    screen: "browser",
    kind: "ask",
    instructions: "Sign in to the portal",
    status: "pending",
    requestedForUserId: null,
    controllerUserId: null,
    note: null,
    expiresAt: new Date(NOW + 4 * 60_000).toISOString(),
    createdAt: new Date(NOW - 60_000).toISOString(),
    resolvedAt: null,
    ...over,
  });

  test("said only while someone is needed there or holds it, or it can't be used: never as a reply starts or ends", async () => {
    const t = await translator("en");
    const words: EntryWords = {
      edition: "cloud",
      locale: "en",
      computer: MACHINE.name,
      lastSeenAt: null,
      person: () => "Ana",
      step: null,
      emailPromised: false,
      now: new Date(NOW),
    };
    const line = (f: AgentComputerFacts) => computerStanding(t, entryState(f, NOW), words);
    // Free, or at work: nothing, so the menu's words stay as they are while a reply runs.
    expect(line(facts())).toBeNull();
    expect(line(facts({ working: true }))).toBeNull();
    // Someone needed there or in control, the computer away or held: said, the same whether the agent works or not.
    const states: Partial<AgentComputerFacts>[] = [
      { handoff: request() },
      { handoff: request({ requestedForUserId: "ana" }) },
      { handoff: request({ status: "active", kind: "takeover", controllerUserId: "me", expiresAt: null }) },
      { handoff: request({ status: "active", kind: "takeover", controllerUserId: "ana", expiresAt: null }) },
      { machine: { ...MACHINE, online: false } },
      { held: true },
    ];
    for (const state of states) {
      const said = line(facts(state));
      expect(STANDING.has(entryState(facts(state), NOW).kind)).toBe(true);
      expect(said).not.toBeNull();
      expect(line(facts({ ...state, working: true }))).toBe(said);
    }
    // A request's time left stays out of it: a countdown would change the menu's words by the minute.
    expect(line(facts({ handoff: request() }))).toBe(
      t("agentComputer.status.needsYou", { ask: "Sign in to the portal" }),
    );
    expect(STANDING.has("working")).toBe(false);
    expect(STANDING.has("available")).toBe(false);
  });
});
