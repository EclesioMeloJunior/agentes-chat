import { type EntryState, type EntryWords, entryLine } from "@agenteschat/client/lib/agent-computer";
import type { TFunction } from "i18next";
import type { HeaderAction, HeaderMenuItem } from "@/ui/headerActions";

/**
 * A conversation's bar on iOS, pure, so the bar (`ChatHeader`), its preview (`app/preview/kit/header.tsx`) and a test
 * lay it out alike.
 *
 * - `menu`, the bar: the system's back button, the conversation's pill and "…", one item a side, so UIKit stands the
 *   pill in the middle of the screen (`centredRoom` for `ONE_A_SIDE`) in every conversation. "…" is the system's menu
 *   while something has no room on the bar (an agent's tasks and its computer, a channel's search and its computer's
 *   line): those first, each saying how it stands, then the conversation's options. While something waits on the reader
 *   it carries their count in amber (iOS 26). An agent's work shows on its face, which wears the ring (a bar item's
 *   image holds still).
 * - `today`, the bar before it, kept for the preview to compare: the agent's tasks and its computer's line drawn by us
 *   first in the right group (`lead`), its computer and "…" (the app's sheet) after them, and the pill in the room left
 *   beside them (`pillRoom`), which UIKit lays after the back button, off the middle.
 */
export type BarVariant = "today" | "menu";

export const BAR_VARIANTS: readonly BarVariant[] = ["today", "menu"];

export const isBarVariant = (value: unknown): value is BarVariant => BAR_VARIANTS.includes(value as BarVariant);

/** The bar's items on each side, the back button and "…": the pill's slot is the room UIKit centres a title in. */
export const ONE_A_SIDE = { left: 1, right: 1 } as const;

/** What has no room on the bar and leads "…"'s menu: a channel's search, an agent's tasks, a computer. */
export type BarThing = "search" | "tasks" | "computer";

/** What the bar knows of the conversation. */
export interface BarFacts {
  /**
   * An agent's DM, whose tasks the reader may see (ADR 0128): their row stays in "…"'s menu whatever their count, as
   * each reply is a task while it runs.
   */
  agentDm?: boolean | undefined;
  /** An agent's tasks, here and elsewhere (none: 0). */
  tasks: number;
  /** How many of them work now. */
  working: number;
  /** How many wait on the reader (`taskSection` "you"). */
  you: number;
  /** Turns waiting for the computer the conversation's agents share (none: 0). */
  queue: number;
  /** A computer this person may open (an agent's, a code session's agent's). */
  computer: boolean;
  /** A channel's search (a DM searches from its options). */
  search?: boolean | undefined;
}

export interface BarLayout {
  /** `today`: our drawn views first in the right group: the tasks' count, then the computer's line (`queue`). */
  lead: ("tasks" | "queue")[];
  /** `today`: the system's buttons before "…". */
  right: BarThing[];
  /** `menu`: what "…"'s menu lists first, in a section of its own. */
  menu: BarThing[];
  /** "…" is the system's menu (`menu`), else the app's options sheet (`today`). */
  systemMenu: boolean;
  /** The count "…" carries in amber: what waits on the reader. */
  moreBadge: number;
  /** The items on each side (`centredRoom`); null: `today`'s room beside the buttons (`pillRoom`). */
  sides: { left: number; right: number } | null;
  /** `today`: the system's buttons besides "…" (`pillRoom`). */
  extraActions: number;
  /** The agent's face wears its aura for its tasks at work, here or elsewhere. */
  aura: boolean;
}

/** Where the conversation's things stand on its bar, laid out as `variant`. */
export function barLayout(variant: BarVariant, facts: BarFacts): BarLayout {
  if (variant === "today") {
    // The computer's line, while turns wait for it, takes the computer's place.
    const queue = facts.queue > 0;
    const right: BarThing[] = [
      ...(facts.computer && !queue ? (["computer"] as const) : []),
      ...(facts.search ? (["search"] as const) : []),
    ];
    return {
      lead: [...(facts.tasks > 0 ? (["tasks"] as const) : []), ...(queue ? (["queue"] as const) : [])],
      right,
      menu: [],
      systemMenu: false,
      moreBadge: 0,
      sides: null,
      extraActions: right.length,
      aura: facts.working > 0,
    };
  }
  return {
    lead: [],
    right: [],
    // The same rows in the same places for as long as the conversation is what it is: react-native-screens resolves a
    // pick by its place in the menu it holds when the finger lifts, so a menu drawn before the bar was set again picks
    // the row it showed. A channel's search and an agent's tasks stay; the computer comes last, the one row that may
    // come and go (its line, while turns wait for a computer the reader may not open), so no other row ever moves.
    menu: [
      ...(facts.search ? (["search"] as const) : []),
      ...(facts.agentDm ? (["tasks"] as const) : []),
      ...(facts.computer || facts.queue > 0 ? (["computer"] as const) : []),
    ],
    systemMenu: true,
    moreBadge: facts.you,
    sides: ONE_A_SIDE,
    extraActions: 0,
    aura: facts.working > 0,
  };
}

/** The words of what leads "…"'s menu (`workRows`). */
export interface WorkWords {
  /** The agent whose tasks they are: its tasks' row is named as its tasks' screen is ("Tasks of Atlas"). */
  agent: string;
  /** How many of its tasks wait on the reader: all its tasks' row says ("1 waits for you"). */
  you: number;
  /**
   * How the computer stands when that is worth a line: someone is needed there or holds it, or it can't be used
   * (`STANDING`); null otherwise (the agent works on it, it is free) or while that isn't known.
   */
  computer: string | null;
  /** Turns waiting for the computer: its row opens the line while there are some. */
  queue: number;
}

/** What each of those rows opens. */
export interface WorkPresses {
  search: () => void;
  tasks: () => void;
  computer: () => void;
  /** The computer's line (the queue's sheet, which leads on to the computer). */
  queue: () => void;
}

/** The section of "…"'s menu that lists what has no room on the bar. */
const WORK = "work";

/**
 * The computer's states "…"'s menu says under "Computer" (`computerStanding`): someone is needed there or holds it, or
 * it can't be used now. Never that the agent works on it or that it is free: those come and go with each reply. Each
 * comes before the agent's work in `entryState`, so a reply starting or ending never changes it.
 */
export const STANDING: ReadonlySet<EntryState["kind"]> = new Set<EntryState["kind"]>([
  "needsYou",
  "needsOther",
  "you",
  "other",
  "offline",
  "paused",
  "held",
]);

/**
 * The line "…"'s menu says under "Computer": how the computer stands while someone is needed there or holds it, or it
 * can't be used (`STANDING`), in its entry's words without a request's time left (a countdown would change it by the
 * minute); null in any other state.
 */
export function computerStanding(t: TFunction, entry: EntryState, words: EntryWords): string | null {
  if (!STANDING.has(entry.kind)) return null;
  const still: EntryState =
    entry.kind === "needsYou" || entry.kind === "needsOther"
      ? { ...entry, handoff: { ...entry.handoff, expiresAt: null } }
      : entry;
  return entryLine(t, still, words);
}

/**
 * The rows that lead "…"'s menu, in `things`' order. Each says under its name only what stays until someone acts,
 * never what comes and goes with each reply: every change of the menu's words sets the bar again, and
 * react-native-screens then makes new items, which may close the menu as it is read (ADR 0128 addendum).
 * - A channel's search.
 * - The agent's tasks, with what waits on the reader ("1 waits for you"). How many it has and how many work are on its
 *   tasks' screen, and its work is the ring on its face.
 * - Its computer, with how it stands while someone is needed there or holds it, or it can't be used (`STANDING`), and,
 *   while turns wait for it, its line first ("3 in line · …"), which the row then opens (the line's sheet leads on to
 *   the computer).
 */
export function workRows(t: TFunction, things: readonly BarThing[], words: WorkWords, presses: WorkPresses) {
  return things.map((thing): HeaderMenuItem => {
    if (thing === "search")
      return {
        label: t("searchPage.searchHere"),
        icon: "search",
        sf: "magnifyingglass",
        section: WORK,
        onPress: presses.search,
      };
    if (thing === "tasks")
      return {
        label: t("taskManager.agentTasks", { name: words.agent }),
        icon: "list",
        sf: "checklist",
        ...(words.you > 0 ? { sub: t("taskManager.waiting", { count: words.you }) } : {}),
        section: WORK,
        onPress: presses.tasks,
      };
    const sub = [words.queue > 0 ? t("taskManager.queue.inLine", { count: words.queue }) : null, words.computer]
      .filter(Boolean)
      .join(" · ");
    return {
      label: t("agentComputer.button"),
      icon: "laptop",
      sf: "laptopcomputer",
      ...(sub ? { sub } : {}),
      section: WORK,
      onPress: words.queue > 0 ? presses.queue : presses.computer,
    };
  });
}

/**
 * "…" on iOS's bar, alone on its side. With something to list, the system's menu: `work` first (what has no room on
 * the bar), then the conversation's `options`, each list a section. With nothing (a person's DM, a thread: their
 * options stay in the app's sheet, which also says what a menu can't, a person's status among them), `onPress` opens
 * that sheet, as it does where the bar draws its own buttons (a pane, ADR 0212). While something waits on the reader
 * (`waiting`) it carries that count in amber, the system's badge (iOS 26; before it there is none, and the tasks' row
 * says it), and says it to a screen reader. Its `id` matches it across a push's or a pop's transition only: when the bar
 * is set again (what it says changed) react-native-screens makes new items, so what it lists leaves out what changes
 * with each reply (`workRows`).
 */
export function moreMenu({
  t,
  label,
  work,
  options,
  waiting,
  onPress,
}: {
  t: TFunction;
  label: string;
  work: HeaderMenuItem[];
  options: HeaderMenuItem[];
  waiting: number;
  onPress: () => void;
}): HeaderAction {
  const menu = [...work, ...options];
  return {
    id: "more",
    icon: "more",
    sf: "ellipsis",
    label,
    ...(waiting > 0
      ? {
          badge: { count: waiting, tone: "amber" as const },
          accessibilityLabel: `${label}, ${t("taskManager.waiting", { count: waiting })}`,
        }
      : {}),
    ...(menu.length > 0 ? { menu } : {}),
    onPress,
  };
}
