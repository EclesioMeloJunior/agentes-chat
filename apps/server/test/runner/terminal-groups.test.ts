import { afterEach, expect, test } from "bun:test";
import {
  type AgentScope,
  isTerminalId,
  type MachineRequest,
  OWN_TERMINAL_GROUP,
  type RunnerAccess,
  type TerminalList,
} from "@agenteschat/adapters/machine-protocol";
import { RunnerError } from "../../runner/errors";
import { describeRequest, type HandlerContext, handleRequest, OP_ROUTES } from "../../runner/handlers";
import type { DataSocket, DataSockets } from "../../runner/streams";
import { type Pty, type PtyOptions, type SpawnPty, type TerminalLimits, Terminals } from "../../runner/terminal";
import { errorCode, memoryDataSocket, waitFor } from "./helpers";

/**
 * A computer counts an agent's terminals by group (ADR 0215 §4): the agent's own folder (`OWN_TERMINAL_GROUP`) or a
 * code session (its id), each with a cap of its own within the computer's; a group's terminals are numbered, listed
 * and ended one by one (`terminal.list`, `terminal.end`).
 */

const opened: Terminals[] = [];
afterEach(() => {
  for (const t of opened.splice(0)) t.closeAll();
});

const dev: AgentScope = { id: "01a142cb-489d-7000-87a3-efb5adb382ca", handle: "dev", name: "Dev" };
const ops: AgentScope = { id: "9f00aa11-0000-7000-8000-000000000000", handle: "ops" };
const SESSION = "0193aaaa-0000-7000-8000-000000000001";
const OTHER = "0193aaaa-0000-7000-8000-000000000002";
const SIZE = { cols: 80, rows: 24 };
const OWN = OWN_TERMINAL_GROUP;

interface FakePty extends Pty {
  hungUp: boolean;
  /** The shell prints. */
  print(text: string): void;
}

/** Shells that live until they exit or are hung up. */
function fakeShells() {
  const shells: FakePty[] = [];
  const spawn: SpawnPty = (_argv, opts: PtyOptions) => {
    let settle: (code: number | null) => void = () => undefined;
    const exited = new Promise<number | null>((resolve) => {
      settle = resolve;
    });
    const pty: FakePty = {
      hungUp: false,
      write: () => undefined,
      resize: () => undefined,
      hangup: () => {
        pty.hungUp = true;
        settle(null);
      },
      kill: () => settle(null),
      exited,
      print: (text) => opts.data(Buffer.from(text)),
    };
    shells.push(pty);
    return pty;
  };
  return { shells, spawn };
}

function setup(limits: Partial<TerminalLimits> = {}) {
  const fake = fakeShells();
  const logs: string[] = [];
  const terminals = new Terminals({
    user: async () => ({ prefix: [], env: { HOME: "/home/dev", SHELL: "/bin/sh" }, cwd: "/srv/agentes/dev" }),
    log: (line) => logs.push(line),
    spawn: fake.spawn,
    system: { platform: "linux", pty: true, runtime: "Bun 1.4.4", uid: 1000 },
    limits,
  });
  opened.push(terminals);
  /** Opens a terminal of `agent` in `group` (none: as an older server asks) on a data socket in memory. */
  const open = async (agent: AgentScope, group: string | undefined, keep?: string) => {
    const data = memoryDataSocket();
    await terminals.open(agent, SIZE, async () => data.socket, undefined, keep, group);
    return { data, shell: fake.shells.at(-1) as FakePty };
  };
  const list = (agent: AgentScope, group: string) => terminals.list(agent.id, group);
  return { terminals, fake, logs, open, list };
}

/** What an open is refused with: its code and its words. */
async function refusal(fn: () => Promise<unknown>) {
  try {
    await fn();
    return null;
  } catch (err) {
    return err instanceof RunnerError ? { code: err.code, message: err.message } : { code: "other", message: "" };
  }
}

test("caps: a session's terminals, the agent's own folder's and the computer's, each refused with its own code", async () => {
  const t = setup({ perAgent: 2, perSession: 2, perMachine: 5 });
  await t.open(dev, SESSION);
  await t.open(dev, SESSION);
  expect(await refusal(() => t.open(dev, SESSION))).toEqual({
    code: "terminals_session_full",
    message: "This code session already has 2 terminals open on this computer",
  });
  // Another session, and the agent's own folder, have room of their own.
  await t.open(dev, OWN);
  await t.open(dev, OWN);
  expect(await refusal(() => t.open(dev, OWN))).toEqual({
    code: "terminals_own_full",
    message: "This agent already has 2 terminals open in its own folder",
  });
  await t.open(dev, OTHER);
  expect(t.terminals.count()).toBe(5);
  // The computer's cap holds over every group and every agent.
  const machineFull = {
    code: "terminals_machine_full",
    message: "This computer already has 5 terminals open, the most it takes",
  };
  expect(await refusal(() => t.open(dev, OTHER))).toEqual(machineFull);
  expect(await refusal(() => t.open(ops, SESSION))).toEqual(machineFull);
  expect(await refusal(() => t.open(ops, OWN))).toEqual(machineFull);
  // A full group says so first, as the server's own count does.
  expect((await refusal(() => t.open(dev, SESSION)))?.code).toBe("terminals_session_full");
  // Asked as an older server does (no group): the computer's cap, in its old words.
  expect(await refusal(() => t.open(ops, undefined))).toEqual({
    code: "too_many_streams",
    message: "As many terminals are open here as this computer takes",
  });
  // No refused open started a shell.
  expect(t.fake.shells).toHaveLength(5);
});

test("caps per session are per agent; with no group an agent's terminals count together, every group's too", async () => {
  const t = setup({ perAgent: 3, perSession: 1, perMachine: 10 });
  await t.open(dev, SESSION);
  // Another agent called into the same session counts its own.
  await t.open(ops, SESSION);
  expect((await refusal(() => t.open(ops, SESSION)))?.code).toBe("terminals_session_full");
  await t.open(dev, OWN);
  // An older server's open: the agent's terminals in every group count against `perAgent`.
  await t.open(dev, undefined);
  expect(await refusal(() => t.open(dev, undefined))).toEqual({
    code: "too_many_streams",
    message: "As many terminals are open here as this computer takes",
  });
  // Opened without a group, it counts in none of the groups' lists, only the computer's.
  expect(t.list(dev, OWN).terminals).toHaveLength(1);
  expect(t.list(dev, SESSION).terminals).toHaveLength(1);
  expect(t.list(dev, OWN).computer).toEqual({ open: 4, max: 10 });
});

test("labels: the lowest free number in the group, taken at once and kept while the terminal lives", async () => {
  const t = setup({ perSession: 5 });
  const [a, b, c] = [await t.open(dev, SESSION), await t.open(dev, SESSION), await t.open(dev, SESSION)];
  const first = t.list(dev, SESSION);
  expect(first.terminals.map((x) => x.label)).toEqual(["1", "2", "3"]);
  const [idA = "", idB = "", idC = ""] = first.terminals.map((x) => x.id);
  for (const id of [idA, idB, idC]) expect(isTerminalId(id)).toBe(true);
  expect(new Set([idA, idB, idC]).size).toBe(3);

  // The second ends: the others keep their numbers, and the next one takes 2.
  b.shell.hangup();
  await waitFor(() => t.list(dev, SESSION).terminals.length === 2);
  expect(t.list(dev, SESSION).terminals.map((x) => [x.label, x.id])).toEqual([
    ["1", idA],
    ["3", idC],
  ]);
  await t.open(dev, SESSION);
  const after = t.list(dev, SESSION).terminals;
  expect(after.map((x) => x.label)).toEqual(["1", "2", "3"]);
  expect(after[1]?.id).not.toBe(idB);
  expect([after[0]?.id, after[2]?.id]).toEqual([idA, idC]);
  expect(a.data.closed).toBeNull();
  expect(c.data.closed).toBeNull();

  // Two opening at once never share a number: each takes its own before anything is awaited.
  t.terminals.closeAll();
  await waitFor(() => t.terminals.count() === 0);
  await Promise.all([t.open(dev, SESSION), t.open(dev, SESSION), t.open(dev, SESSION)]);
  expect(t.list(dev, SESSION).terminals.map((x) => x.label)).toEqual(["1", "2", "3"]);

  // Each group, and each agent in a group, counts from 1.
  await t.open(dev, OTHER);
  await t.open(dev, OWN);
  await t.open(ops, SESSION);
  expect(t.list(dev, OTHER).terminals.map((x) => x.label)).toEqual(["1"]);
  expect(t.list(dev, OWN).terminals.map((x) => x.label)).toEqual(["1"]);
  expect(t.list(ops, SESSION).terminals.map((x) => x.label)).toEqual(["1"]);
});

test("list: the group's terminals by number, its name, when it opened, whether shown, the caps and the computer's count", async () => {
  const t = setup({ perAgent: 2, perSession: 4, perMachine: 9, keptMs: 60_000 });
  const before = Date.now();
  // Still opening (no data socket yet): listed, nobody shows it.
  let ready: (socket: DataSocket) => void = () => undefined;
  const data = memoryDataSocket();
  const opening = t.terminals.open(
    dev,
    SIZE,
    () => new Promise<DataSocket>((resolve) => (ready = resolve)),
    undefined,
    "person-1.tab-0001",
    SESSION,
  );
  await waitFor(() => t.fake.shells.length === 1);
  expect(t.list(dev, SESSION).terminals).toMatchObject([{ label: "1", watched: false }]);
  ready(data.socket);
  await opening;
  await t.open(dev, SESSION);
  await t.open(ops, OWN);

  const listed: TerminalList = t.list(dev, SESSION);
  expect(listed).toEqual({
    terminals: [
      { id: expect.any(String), label: "1", keep: "person-1.tab-0001", openedAt: expect.any(Number), watched: true },
      { id: expect.any(String), label: "2", keep: null, openedAt: expect.any(Number), watched: true },
    ],
    max: 4,
    computer: { open: 3, max: 9 },
  });
  for (const x of listed.terminals) expect(x.openedAt).toBeGreaterThanOrEqual(before);
  // The own folder's cap is the agent's.
  expect(t.list(ops, OWN)).toMatchObject({ max: 2, computer: { open: 3, max: 9 } });
  // A group with nothing open, or another agent's view of a session: nothing listed, the computer still counted.
  expect(t.list(dev, OTHER)).toEqual({ terminals: [], max: 4, computer: { open: 3, max: 9 } });
  expect(t.list(ops, SESSION).terminals).toEqual([]);

  // A kept terminal whose viewer left isn't shown; it is again once someone comes back to it.
  data.end();
  expect(t.list(dev, SESSION).terminals.map((x) => x.watched)).toEqual([false, true]);
  const back = memoryDataSocket();
  await t.terminals.open(dev, SIZE, async () => back.socket, undefined, "person-1.tab-0001", SESSION);
  expect(t.list(dev, SESSION).terminals.map((x) => x.watched)).toEqual([true, true]);
  expect(t.fake.shells).toHaveLength(3);
});

test("end: one terminal of the group closes and its viewer is told why; another group's, agent's or a gone id is false", async () => {
  const t = setup();
  const mine = await t.open(dev, SESSION);
  const other = await t.open(dev, OTHER);
  const own = await t.open(dev, OWN);
  const theirs = await t.open(ops, SESSION);
  const [id] = t.list(dev, SESSION).terminals.map((x) => x.id) as [string];
  const otherId = t.list(dev, OTHER).terminals[0]?.id as string;

  // Never one of another group or another agent, whatever the id.
  expect(t.terminals.end(dev.id, OTHER, id)).toEqual({ ended: false });
  expect(t.terminals.end(dev.id, OWN, id)).toEqual({ ended: false });
  expect(t.terminals.end(ops.id, SESSION, id)).toEqual({ ended: false });
  expect(t.terminals.end(dev.id, SESSION, otherId)).toEqual({ ended: false });
  expect(t.terminals.end(dev.id, SESSION, "AAAAAAAAAAAA")).toEqual({ ended: false });
  expect(mine.shell.hungUp).toBe(false);

  expect(t.terminals.end(dev.id, SESSION, id)).toEqual({ ended: true });
  expect(mine.shell.hungUp).toBe(true);
  await waitFor(() => mine.data.closed !== null);
  expect(mine.data.bytes().toString()).toBe("\r\n[it was closed from the code session]\r\n");
  expect(mine.data.texts().map((x) => JSON.parse(x))).toEqual([{ type: "exit", code: null }]);
  expect(mine.data.closed?.code).toBe(1000);
  expect(t.logs.at(-1)).toBe("the terminal as dev ended after 0 min (it was closed from the code session)");
  expect(t.list(dev, SESSION).terminals).toEqual([]);
  // Already ended: false.
  expect(t.terminals.end(dev.id, SESSION, id)).toEqual({ ended: false });
  for (const left of [other, own, theirs]) {
    expect(left.shell.hungUp).toBe(false);
    expect(left.data.closed).toBeNull();
  }
});

test("a kept terminal is found again only in its own group, and coming back to it is never refused", async () => {
  const t = setup({ perAgent: 5, perSession: 1, keptMs: 60_000 });
  const first = await t.open(dev, SESSION, "person-1.tab-0001");
  first.data.end();
  expect(first.shell.hungUp).toBe(false);
  // At the session's cap, the same name comes back to its shell.
  const again = await t.open(dev, SESSION, "person-1.tab-0001");
  expect(t.fake.shells).toHaveLength(1);
  expect(again.shell).toBe(first.shell);
  // Any other name in that session is one more terminal, refused.
  expect((await refusal(() => t.open(dev, SESSION, "person-1.tab-0002")))?.code).toBe("terminals_session_full");
  // That name in another session, the own folder, or from an older server: a shell of its own.
  await t.open(dev, OTHER, "person-1.tab-0001");
  await t.open(dev, OWN, "person-1.tab-0001");
  await t.open(dev, undefined, "person-1.tab-0001");
  expect(t.fake.shells).toHaveLength(4);
  expect(t.list(dev, SESSION).terminals).toHaveLength(1);
});

const scope = { signal: new AbortController().signal, output: () => undefined };
const ACCESS = (terminal: boolean): RunnerAccess => ({
  folders: [],
  tools: { claude: false, codex: false, commands: true, terminal },
});

/** A runner's handlers with these terminals; the data socket of every open is one in memory. */
function handlerFor(terminals: Terminals | undefined, over: Partial<HandlerContext> = {}) {
  let terminalOn = true;
  let paused = false;
  const ctx: HandlerContext = {
    workspaceReal: "/srv/agentes",
    exec: true,
    token: "agm_x",
    access: () => ACCESS(terminalOn),
    paused: () => paused,
    streams: { dial: async () => memoryDataSocket().socket } as unknown as DataSockets,
    ...(terminals ? { terminals } : {}),
    ...over,
  };
  const ask = (req: Record<string, unknown>) =>
    handleRequest(ctx, { agent: dev, ...req } as unknown as MachineRequest, scope);
  return {
    ask,
    code: (req: Record<string, unknown>) => errorCode(() => ask(req)),
    terminal: (on: boolean) => {
      terminalOn = on;
    },
    pause: (on: boolean) => {
      paused = on;
    },
  };
}

/** A bare context with these terminals. */
const handlerCtx = (terminals: Terminals): HandlerContext => ({
  workspaceReal: "/srv/agentes",
  exec: true,
  token: "agm_x",
  terminals,
});

const STREAM = { op: "stream.open", streamId: "A".repeat(43), kind: "terminal", cols: 80, rows: 24 };

test("handlers: a terminal's group and id are checked; terminal.list and terminal.end act in that group", async () => {
  const t = setup();
  const h = handlerFor(t.terminals);
  for (const group of ["nope", "", 5, SESSION.toUpperCase().replace(/-/g, ""), `${SESSION}x`]) {
    expect(await h.code({ ...STREAM, group })).toBe("bad_request");
  }
  expect(t.fake.shells).toHaveLength(0);
  expect(await h.ask({ ...STREAM, group: SESSION })).toEqual({ opened: true });
  expect(await h.ask({ ...STREAM, group: OWN })).toEqual({ opened: true });
  // An older server sends none: counted by agent, as before.
  expect(await h.ask(STREAM)).toEqual({ opened: true });
  expect(t.fake.shells).toHaveLength(3);

  const listed = (await h.ask({ op: "terminal.list", group: SESSION })) as TerminalList;
  expect(listed).toMatchObject({ terminals: [{ label: "1", watched: true }], computer: { open: 3 } });
  for (const group of ["nope", undefined, 7]) {
    expect(await h.code({ op: "terminal.list", group })).toBe("bad_request");
    expect(await h.code({ op: "terminal.end", group, terminalId: listed.terminals[0]?.id })).toBe("bad_request");
  }
  for (const id of ["short", "A".repeat(13), "AAAAAAAAAAA/", undefined, 12]) {
    expect(await h.code({ op: "terminal.end", group: SESSION, terminalId: id })).toBe("bad_request");
  }
  // A terminal belongs to an agent.
  expect(
    await errorCode(() =>
      handleRequest(handlerCtx(t.terminals), { op: "terminal.list", group: SESSION } as MachineRequest, scope),
    ),
  ).toBe("bad_request");

  expect(await h.ask({ op: "terminal.end", group: OWN, terminalId: listed.terminals[0]?.id })).toEqual({
    ended: false,
  });
  expect(await h.ask({ op: "terminal.end", group: SESSION, terminalId: listed.terminals[0]?.id })).toEqual({
    ended: true,
  });
  await waitFor(() => t.list(dev, SESSION).terminals.length === 0);
});

test("handlers: with the terminal switch off nothing is listed and ending still goes; paused, both answer; none here is terminal_unavailable", async () => {
  const t = setup({ perMachine: 7 });
  const h = handlerFor(t.terminals);
  await h.ask({ ...STREAM, group: SESSION });
  await h.ask({ ...STREAM, group: SESSION });
  const [first, second] = t.list(dev, SESSION).terminals.map((x) => x.id);

  // Paused: a new terminal waits, its list and its close don't (they are no new work).
  h.pause(true);
  expect(await h.code({ ...STREAM, group: SESSION })).toBe("paused");
  expect(((await h.ask({ op: "terminal.list", group: SESSION })) as TerminalList).terminals).toHaveLength(2);
  expect(await h.ask({ op: "terminal.end", group: SESSION, terminalId: first })).toEqual({ ended: true });
  h.pause(false);
  await waitFor(() => t.list(dev, SESSION).terminals.length === 1);

  // Switched off (which closes them all on the computer): nothing listed, nothing counted; ending one still goes.
  h.terminal(false);
  expect(await h.ask({ op: "terminal.list", group: SESSION })).toEqual({
    terminals: [],
    max: 3,
    computer: { open: 0, max: 7 },
  });
  expect(await h.ask({ op: "terminal.end", group: SESSION, terminalId: second })).toEqual({ ended: true });
  expect(await h.code({ ...STREAM, group: SESSION })).toBe("not_allowed");

  // A runner that opens no terminals.
  const none = handlerFor(undefined);
  expect(await none.code({ op: "terminal.list", group: SESSION })).toBe("terminal_unavailable");
  expect(await none.code({ op: "terminal.end", group: SESSION, terminalId: "AAAAAAAAAAAA" })).toBe(
    "terminal_unavailable",
  );
});

test("in system mode root lists and ends the terminals itself, as it opens them", async () => {
  const t = setup();
  const h = handlerFor(t.terminals, { systemMode: () => true });
  expect(OP_ROUTES["terminal.list"]).toBe("machine");
  expect(OP_ROUTES["terminal.end"]).toBe("machine");
  expect(OP_ROUTES["stream.open"]).toBe("machine");
  await h.ask({ ...STREAM, group: SESSION });
  const listed = (await h.ask({ op: "terminal.list", group: SESSION })) as TerminalList;
  expect(listed.terminals).toHaveLength(1);
  expect(await h.ask({ op: "terminal.end", group: SESSION, terminalId: listed.terminals[0]?.id })).toEqual({
    ended: true,
  });
  // An agent's own op with no worker to run it: refused, while these went.
  expect(await h.code({ op: "exec", command: "ls" })).toBe("not_allowed");
});

test("the log line names the group and the terminal", () => {
  const list = { op: "terminal.list", agent: dev, group: SESSION } as MachineRequest;
  const end = { op: "terminal.end", agent: dev, group: OWN, terminalId: "AbCdEfGhIjKl" } as MachineRequest;
  expect(describeRequest(list)).toBe(`[dev] terminal.list in ${SESSION}`);
  expect(describeRequest(end)).toBe("[dev] terminal.end AbCdEfGhIjKl in own");
});
