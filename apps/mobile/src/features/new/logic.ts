import type { Agent } from "@agenteschat/client";
import { can, makesAgents } from "@agenteschat/client/lib/permissions";
import type { ConversationRow } from "../chats/logic";
import { fold } from "../search/logic";

/**
 * The pure part of "New" (the "+" of the tabs): the agents in its row, who its search finds, what its "Create" list
 * offers, and the name suggested for a new agent.
 */

/**
 * The agents in "New"'s row, the one you talked to last first: agents with a direct conversation, newest first, then
 * the rest by name. Agents that don't talk to you are left out.
 */
export function askTargets(agents: readonly Agent[], rows: readonly ConversationRow[]): Agent[] {
  const talkable = agents.filter((a) => a.canTalk !== false);
  const lastAt = new Map<string, string>();
  for (const r of rows) {
    if (r.kind !== "dm" || r.with.type !== "agent" || !r.at) continue;
    const prev = lastAt.get(r.with.id);
    if (!prev || r.at > prev) lastAt.set(r.with.id, r.at);
  }
  return talkable.sort((a, b) => {
    const ta = lastAt.get(a.id);
    const tb = lastAt.get(b.id);
    if (ta && tb) return tb.localeCompare(ta);
    if (ta) return -1;
    if (tb) return 1;
    return a.name.localeCompare(b.name);
  });
}

/**
 * People and agents a new DM can reach. The directory is stable across keystrokes, unlike the search term.
 * Keep the original entries for opening a DM. Equal names stay in directory order.
 */
export function chatDirectory<P extends { userId: string; name: string }>(
  agents: readonly Agent[],
  people: Iterable<P>,
  meId: string | null | undefined,
) {
  const order = new Intl.Collator();
  const byName = (a: { name: string }, b: { name: string }) => order.compare(a.name, b.name);
  const talkable = agents.filter((a) => a.canTalk !== false).sort(byName);
  const others = Array.from(people)
    .filter((p) => p.userId !== meId)
    .sort(byName);
  const names = others.map((p) => fold(p.name));
  const fields = talkable.map((a) => [fold(a.name), fold(a.role ?? ""), fold(a.handle ?? "")]);
  return (q: string) => {
    const term = fold(q);
    if (!term) return { agents: talkable, people: others };
    return {
      agents: talkable.filter((_, i) => fields[i]?.some((field) => field.includes(term))),
      people: others.filter((_, i) => names[i]?.includes(term)),
    };
  };
}

/** Keep each group short so the people below the agents stay within reach. Search always uses the full directory. */
export function recipientPage<T>(rows: readonly T[], pages: number) {
  const shown = rows.slice(0, pages * 16);
  return { shown, remaining: rows.length - shown.length };
}

/**
 * What "New" offers to start, in its order; `invite` is a list of its own at the end. A conversation is not here:
 * the search on top already starts one.
 */
export type CreateItem =
  | "agent"
  | "channel"
  | "task"
  | "routine"
  | "wiki"
  | "spreadsheet"
  | "slides"
  | "canvas"
  | "invite";

const CREATE_ORDER: readonly CreateItem[] = [
  "agent",
  "channel",
  "task",
  "routine",
  "wiki",
  "spreadsheet",
  "slides",
  "canvas",
  "invite",
];

/**
 * Whether this person may start `item`, as the server checks it (ADR 0085): an agent (`create_agents`, and none while
 * the workspace is being deleted, as on the web), a channel (`create_channels`), a task (`post`), a routine (some agent
 * they may make one for, `createsRoutines`: the agents' `createsRoutinesFor`, who set up its routines, which "Create
 * routines" gives only where it reaches, and whom it answers, since a routine asks it on its creator's behalf; ADR 0085
 * addendum of 2026-11-17), a wiki page (`edit_wiki`), a spreadsheet, a presentation or a canvas in the Drive
 * (`upload_files`, as any file there, ADR 0196) and invitations (`invite_people`).
 */
export function mayCreate(
  org: { permissions?: readonly string[]; deletion?: unknown } | null | undefined,
  item: CreateItem,
  { createsRoutines = false }: { createsRoutines?: boolean } = {},
): boolean {
  const allowed: Record<CreateItem, boolean> = {
    agent: makesAgents(org),
    channel: can(org, "create_channels"),
    task: can(org, "post"),
    routine: createsRoutines,
    wiki: can(org, "edit_wiki"),
    spreadsheet: can(org, "upload_files"),
    slides: can(org, "upload_files"),
    canvas: can(org, "upload_files"),
    invite: can(org, "invite_people"),
  };
  return allowed[item];
}

/** What this person may start from "New". */
export function createItems(
  org: { permissions?: readonly string[]; deletion?: unknown } | null | undefined,
  { createsRoutines }: { createsRoutines: boolean },
): CreateItem[] {
  return CREATE_ORDER.filter((item) => mayCreate(org, item, { createsRoutines }));
}

/** Names offered for a new agent (short, friendly, easy to call). */
export const AGENT_NAMES = ["Lu", "Nina", "Theo", "Iris", "Ada", "Otto", "Clara", "Bento", "Dora", "Rui"] as const;

const foldAgentName = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

/** The name suggested for a new agent: the first of `pool` nobody uses yet, else the first with a number. */
export function suggestAgentName(taken: readonly string[], pool: readonly string[] = AGENT_NAMES): string {
  const used = new Set(taken.map(foldAgentName));
  const free = pool.find((n) => !used.has(foldAgentName(n)));
  if (free) return free;
  const base = pool[0] ?? "Agente";
  for (let i = 2; ; i++) if (!used.has(foldAgentName(`${base} ${i}`))) return `${base} ${i}`;
}
