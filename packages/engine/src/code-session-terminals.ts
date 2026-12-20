import {
  type AgentScope,
  isTerminalId,
  type MachineRequest,
  parseTerminalList,
  TERMINAL_GROUP_PROTOCOL,
  type TerminalList,
  type TerminalListed,
} from "@agenteschat/adapters";
import { and, type Database, eq, inArray, schema } from "@agenteschat/db";
import { getAgentCached } from "./agents";
import { requireCodeSession } from "./code-sessions";
import { ConflictError, ForbiddenError, NotFoundError } from "./errors";
import { type MachineCaller, MachineRequestError } from "./machine-hub";
import { MachineOfflineError, MachinePausedError, requireComputerDriver } from "./machines";
import { can, getMembership } from "./organizations";
import { accountInUse } from "./standing";

/**
 * A code session's terminals (ADR 0215 §4): the shells people opened in its worktree, which its computer counts in the
 * session's own group (`TERMINAL_GROUP_PROTOCOL`, the session's id), for the count the session's add menu shows and,
 * at the cap, the list to close one from. Whoever may open one there sees them: a reader of the session who may drive
 * its agent's computer. A kept terminal's name starts with the id of the person who opened it (`<userId>.<name>`, put
 * there by the server), which says whose it is.
 */

const { organizationMembers, users } = schema;

type Deps = { db: Database; hub?: Pick<MachineCaller, "call"> | null };

/** Where a session's terminals are: its computer, and the agent as that computer knows it. */
type Place = { machineId: string; agent: AgentScope };

/** A person waits on the computer for a list or a close: it answers at once, unless its agent's work keeps it busy. */
const TERMINALS_ANSWER_MS = 10_000;
/** The latest time a date holds: an opening time past it, from a computer's bad clock, is read as that. */
const LATEST_MS = 8.64e15;

/** One of a session's terminals, as the apps list it. */
export interface CodeTerminal {
  /** What closing it takes (`endCodeSessionTerminal`). */
  id: string;
  /** Its number in the session: the lowest free one when it opened, kept while it lives. */
  n: number;
  /** The person asking opened it. */
  mine: boolean;
  /** Only on their own: the name their app opened it with (`keep=`), which its tab keeps. */
  keep: string | null;
  /** Who opened it; null when nothing says (opened without a name) or they are no longer in the workspace. */
  by: { id: string; name: string } | null;
  /** Someone has it on screen now. */
  watched: boolean;
  openedAt: string;
}

/** A session's terminals and the caps they count against (`GET …/code-sessions/{sessionId}/terminals`). */
export interface CodeTerminals {
  /**
   * The session's computer counts terminals by session and lists them (`TERMINAL_GROUP_PROTOCOL`), and its agent still
   * uses that computer. Otherwise everything here is empty.
   */
  supported: boolean;
  /** The session's terminals open now, and the most it may have. */
  open: number;
  max: number;
  /** Every terminal open on the computer, any agent's, and the most it takes. */
  computer: { open: number; max: number };
  /** By number. */
  terminals: CodeTerminal[];
}

const noTerminals = (): CodeTerminals => ({
  supported: false,
  open: 0,
  max: 0,
  computer: { open: 0, max: 0 },
  terminals: [],
});

const offline = () => new ConflictError("This session's computer isn't reachable", "code_session.offline");
const gone = () => new NotFoundError("This terminal isn't open any more", "code_session.terminal_gone");

/** Who opened a kept terminal: the person's id in front of its name (`<userId>.<name>`); null for one with no name. */
function openerOf(keep: string | null): string | null {
  if (!keep) return null;
  const dot = keep.indexOf(".");
  return dot > 0 ? keep.slice(0, dot) : null;
}

/**
 * Where a session's terminals are, for a reader of the session who may drive its agent's computer (who may open one
 * there, ADR 0058 §4). No place where they can't be listed: a computer that counts terminals by agent alone (older than
 * `TERMINAL_GROUP_PROTOCOL`), or one the agent no longer uses (another, or none since its own was removed), where the
 * session's terminals don't open.
 */
async function terminalsOf(deps: Deps, userId: string, orgId: string, sessionId: string) {
  const row = await requireCodeSession(deps.db, userId, orgId, sessionId);
  // An agent with no computer now has none to drive: like one that moved, not a missing session.
  const machine = await requireComputerDriver(deps.db, userId, orgId, row.agentId).catch((error: unknown) => {
    if (error instanceof NotFoundError) return null;
    throw error;
  });
  if (!machine || machine.id !== row.machineId || machine.protocol < TERMINAL_GROUP_PROTOCOL) {
    return { row, place: null };
  }
  const agent = await getAgentCached(deps.db, orgId, row.agentId);
  if (!agent) throw new NotFoundError("Agent not found");
  const place: Place = { machineId: machine.id, agent: { id: agent.id, handle: agent.handle, name: agent.name } };
  return { row, place };
}

/** Asks the session's computer: out of reach or paused, it is the session's computer offline, as its git reads say. */
async function ask<Op extends "terminal.list" | "terminal.end">(
  deps: Deps,
  machineId: string,
  request: Extract<MachineRequest, { op: Op }>,
) {
  if (!deps.hub) throw offline();
  try {
    return await deps.hub.call<Op>(machineId, request, { timeoutMs: TERMINALS_ANSWER_MS });
  } catch (error) {
    if (error instanceof MachineOfflineError || error instanceof MachinePausedError) throw offline();
    throw error;
  }
}

/** The session's group on its computer: its terminals, its cap and the computer's count, checked. */
async function listOn(deps: Deps, place: Place, sessionId: string): Promise<TerminalList> {
  const reply = await ask<"terminal.list">(deps, place.machineId, {
    op: "terminal.list",
    agent: place.agent,
    group: sessionId,
  });
  const list = parseTerminalList(reply);
  if (!list) throw new MachineRequestError("internal", "The computer's answer wasn't a list of terminals");
  return list;
}

/** The people who opened these terminals, by id: only members of the workspace whose account is in use. */
async function openerNames(db: Database, orgId: string, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(organizationMembers)
    .innerJoin(users, eq(users.id, organizationMembers.userId))
    .where(and(eq(organizationMembers.orgId, orgId), inArray(organizationMembers.userId, ids), accountInUse));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** A terminal as `userId` sees it; `at`: its place in the computer's list, its number when its label isn't one. */
function terminalView(t: TerminalListed, at: number, userId: string, names: Map<string, string>): CodeTerminal {
  const by = openerOf(t.keep);
  const name = by ? names.get(by) : undefined;
  const mine = by === userId;
  return {
    id: t.id,
    n: /^[1-9]\d{0,3}$/.test(t.label) ? Number(t.label) : at + 1,
    mine,
    // The app's own name for it, which its tab keeps: only the person who opened it gets it back.
    keep: mine && t.keep ? t.keep.slice(userId.length + 1) : null,
    by: by && name !== undefined ? { id: by, name } : null,
    watched: t.watched,
    openedAt: new Date(Math.min(t.openedAt, LATEST_MS)).toISOString(),
  };
}

/**
 * `GET …/code-sessions/{sessionId}/terminals`: the session's terminals on its computer, each with who opened it, for a
 * reader of the session who may drive its agent's computer; `supported: false` and nothing open where the computer
 * can't list them (older than `TERMINAL_GROUP_PROTOCOL`) or the agent no longer uses it (it moved to another computer,
 * or has none). `code_session.offline` while the computer can't be reached.
 */
export async function codeSessionTerminals(
  deps: Deps,
  userId: string,
  orgId: string,
  sessionId: string,
): Promise<CodeTerminals> {
  const { row, place } = await terminalsOf(deps, userId, orgId, sessionId);
  if (!place) return noTerminals();
  const list = await listOn(deps, place, row.id);
  const openers = new Set<string>();
  for (const t of list.terminals) {
    const by = openerOf(t.keep);
    if (by) openers.add(by);
  }
  const names = await openerNames(deps.db, orgId, [...openers]);
  const terminals = list.terminals.map((t, at) => terminalView(t, at, userId, names)).sort((a, b) => a.n - b.n);
  return {
    supported: true,
    open: terminals.length,
    max: list.max,
    computer: { open: list.computer.open, max: list.computer.max },
    terminals,
  };
}

/**
 * `DELETE …/code-sessions/{sessionId}/terminals/{terminalId}`: closes one of the session's terminals, its shell and
 * whatever shows it, for a reader of the session who may drive its agent's computer and who opened that terminal or the
 * session, or an admin (`code_session.terminal_not_yours` for anyone else). `code_session.terminal_gone` when it isn't
 * open (any more), `code_session.offline` while the computer can't be reached.
 */
export async function endCodeSessionTerminal(
  deps: Deps,
  userId: string,
  orgId: string,
  sessionId: string,
  terminalId: string,
): Promise<void> {
  const { row, place } = await terminalsOf(deps, userId, orgId, sessionId);
  // Where they can't be listed, none of the session's is open there.
  if (!place || !isTerminalId(terminalId)) throw gone();
  // Who opened the session, and admins, close any of its terminals; anyone else only one they opened.
  const closesAny = row.createdBy === userId || can(await getMembership(deps.db, userId, orgId), "administrator");
  if (!closesAny) {
    const terminal = (await listOn(deps, place, row.id)).terminals.find((t) => t.id === terminalId);
    if (!terminal) throw gone();
    if (openerOf(terminal.keep) !== userId) {
      throw new ForbiddenError(
        "Only who opened this terminal, who opened the session and admins can close it",
        "code_session.terminal_not_yours",
      );
    }
  }
  // Always in the session's own group: the computer ends nothing of another session's or of the agent's own folder.
  const { ended } = await ask<"terminal.end">(deps, place.machineId, {
    op: "terminal.end",
    agent: place.agent,
    group: row.id,
    terminalId,
  });
  if (!ended) throw gone();
}
