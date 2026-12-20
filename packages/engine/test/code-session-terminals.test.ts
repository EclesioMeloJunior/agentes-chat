import { afterEach, describe, expect, test } from "bun:test";
import {
  DESKTOP_PROTOCOL,
  type MachineErrorCode,
  type MachineRequest,
  OWN_TERMINAL_GROUP,
  STREAM_CLOSE,
  type StreamRequest,
  TERMINAL_GROUP_PROTOCOL,
  TERMINALS_MACHINE_FULL,
  TERMINALS_OWN_FULL,
  TERMINALS_SESSION_FULL,
} from "@agenteschat/adapters";
import { eq, schema } from "@agenteschat/db";
import {
  authorizeStream,
  ConflictError,
  codeSessionTerminals,
  createStreamBroker,
  endCodeSessionTerminal,
  ForbiddenError,
  insertMessage,
  isNewWork,
  type MachineCaller,
  type MachineHub,
  MachineOfflineError,
  MachinePausedError,
  MachineRequestError,
  NotFoundError,
  type StreamBrokerDeps,
  type StreamInput,
} from "../src";
import { addMember, type Fixture, setup } from "./fixtures";
import { pairMachine } from "./machine-fixtures";
import { fakeSocket, until } from "./stream-fixtures";

/**
 * A code session's terminals (ADR 0215 §4): the broker counts a terminal among its group's where the computer does
 * (`TERMINAL_GROUP_PROTOCOL`), says which cap a refusal met, and sends the group only to a computer that takes it; the
 * session's list and close go to its computer for whoever may open one there.
 */

let f: Fixture;
let stopBroker: (() => void) | undefined;
afterEach(async () => {
  stopBroker?.();
  stopBroker = undefined;
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const SESSION = "0193aaaa-0000-7000-8000-00000000000a";
const OTHER_SESSION = "0193aaaa-0000-7000-8000-00000000000b";
const terminal = (group?: string): StreamRequest => ({
  kind: "terminal",
  cols: 80,
  rows: 24,
  ...(group === undefined ? {} : { group }),
});

const paired = () => pairMachine({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, { name: "Box" });
type Paired = Awaited<ReturnType<typeof paired>>;

/**
 * A broker whose hub plays the runner (each `stream.open` dials and says hello) unless `reply` answers, with every
 * stream allowed on `machine` and the target `extra` adds (`groups`, `keeps`…).
 */
function brokerFor(
  machine: Paired,
  options: {
    target?: { groups?: boolean; keeps?: boolean };
    reply?: (request: MachineRequest) => Promise<unknown>;
    limits?: StreamBrokerDeps["limits"];
  } = {},
) {
  const requests: MachineRequest[] = [];
  const hub = {
    async call(_machineId: string, request: MachineRequest) {
      requests.push(request);
      if (options.reply) return options.reply(request);
      if (request.op !== "stream.open") throw new Error(`unexpected ${request.op}`);
      const link = broker.accept(fakeSocket().socket);
      await broker.fromRunner(
        link,
        JSON.stringify({ type: "stream.hello", token: machine.token, streamId: request.streamId }),
      );
      return { opened: true };
    },
  } as unknown as Pick<MachineHub, "call">;
  const broker = createStreamBroker({
    db: f.db,
    hub,
    authorize: async (input) => ({
      machineId: machine.machineId,
      agent: { id: input.agentId, handle: "dev" },
      ...options.target,
    }),
    limits: options.limits,
  });
  stopBroker = () => broker.stop();
  const open = async (request: StreamRequest, agentId = f.agent.id) => {
    const viewer = fakeSocket();
    const input: StreamInput = { userId: f.owner.id, orgId: f.org.id, agentId, request };
    const stream = broker.open(viewer.socket, input);
    await until(() => stream.runner !== null || viewer.closed !== null, "the stream");
    return viewer.closed;
  };
  return { broker, requests, open };
}

describe("the broker's terminal caps by group", () => {
  test("a session's, the agent's own folder's and the computer's, each refusal saying which it met", async () => {
    f = await setup();
    const machine = await paired();
    const { open, requests } = brokerFor(machine, {
      target: { groups: true },
      limits: { terminalsPerSession: 2, terminalsPerAgent: 2, terminalsPerMachine: 6 },
    });
    expect(await open(terminal(SESSION))).toBeNull();
    expect(await open(terminal(SESSION))).toBeNull();
    expect(await open(terminal(SESSION))).toEqual({ code: STREAM_CLOSE.tooMany, reason: TERMINALS_SESSION_FULL });
    // The session's full: the agent's own folder and another session count apart.
    expect(await open(terminal(OWN_TERMINAL_GROUP))).toBeNull();
    expect(await open(terminal(OWN_TERMINAL_GROUP))).toBeNull();
    expect(await open(terminal(OWN_TERMINAL_GROUP))).toEqual({
      code: STREAM_CLOSE.tooMany,
      reason: TERMINALS_OWN_FULL,
    });
    expect(await open(terminal(OTHER_SESSION))).toBeNull();
    // Another agent's own group on the same computer fills the computer's cap.
    expect(await open(terminal(OWN_TERMINAL_GROUP), "ops")).toBeNull();
    expect(await open(terminal(OWN_TERMINAL_GROUP), "qa")).toEqual({
      code: STREAM_CLOSE.tooMany,
      reason: TERMINALS_MACHINE_FULL,
    });
    // A group's cap is met first, then the computer's: a full session says so even with the computer full.
    expect(await open(terminal(SESSION))).toEqual({ code: STREAM_CLOSE.tooMany, reason: TERMINALS_SESSION_FULL });
    // Each request carries its group, as the address set it.
    const groups = requests.map((r) => (r.op === "stream.open" && r.kind === "terminal" ? (r.group ?? null) : null));
    expect(groups).toEqual([
      SESSION,
      SESSION,
      OWN_TERMINAL_GROUP,
      OWN_TERMINAL_GROUP,
      OTHER_SESSION,
      OWN_TERMINAL_GROUP,
    ]);
  });

  test("a computer that doesn't count by group gets no group, and the agent's terminals count together", async () => {
    f = await setup();
    const machine = await paired();
    const { open, requests } = brokerFor(machine, { limits: { terminalsPerSession: 1, terminalsPerAgent: 2 } });
    expect(await open(terminal(SESSION))).toBeNull();
    // A session's cap of one means nothing here: the agent's two.
    expect(await open(terminal(SESSION))).toBeNull();
    expect(await open(terminal(OTHER_SESSION))).toEqual({ code: STREAM_CLOSE.tooMany, reason: "too_many_streams" });
    expect(requests).toHaveLength(2);
    for (const r of requests) expect(r).not.toHaveProperty("group");
  });

  test("a terminal with no group where the computer counts by group is counted by agent, as before", async () => {
    f = await setup();
    const machine = await paired();
    const { open } = brokerFor(machine, { target: { groups: true }, limits: { terminalsPerAgent: 1 } });
    expect(await open(terminal())).toBeNull();
    expect(await open(terminal())).toEqual({ code: STREAM_CLOSE.tooMany, reason: "too_many_streams" });
  });

  test("the computer's refusals: each terminal cap closes the viewer as too many with its own code", async () => {
    f = await setup();
    const machine = await paired();
    let code: MachineErrorCode = "too_many_streams";
    const { open } = brokerFor(machine, {
      target: { groups: true },
      reply: async () => {
        throw new MachineRequestError(code, "full");
      },
    });
    for (code of [TERMINALS_SESSION_FULL, TERMINALS_OWN_FULL, TERMINALS_MACHINE_FULL, "too_many_streams"] as const) {
      expect(await open(terminal(SESSION))).toEqual({ code: STREAM_CLOSE.tooMany, reason: code });
    }
    code = "terminal_unavailable";
    expect(await open(terminal(SESSION))).toEqual({ code: STREAM_CLOSE.refused, reason: "terminal_unavailable" });
  });
});

describe("where a terminal opens", () => {
  test("a computer at the group protocol counts terminals by group; one below doesn't", async () => {
    f = await setup();
    const machine = await paired();
    await f.db.update(schema.agents).set({ machineId: machine.machineId }).where(eq(schema.agents.id, f.agent.id));
    const setMachine = (protocol: number) =>
      f.db
        .update(schema.machines)
        .set({
          protocol,
          access: { folders: [], tools: { claude: false, codex: false, commands: true, terminal: true } },
          executors: { terminal: { available: true } },
        })
        .where(eq(schema.machines.id, machine.machineId));
    const deps = { db: f.db, hub: { isLocal: (id: string) => id === machine.machineId } };
    const check = () =>
      authorizeStream(deps, {
        userId: f.owner.id,
        orgId: f.org.id,
        agentId: f.agent.id,
        request: terminal(OWN_TERMINAL_GROUP),
      });
    await setMachine(TERMINAL_GROUP_PROTOCOL);
    expect(await check()).toMatchObject({ machineId: machine.machineId, groups: true, keeps: true, takesCwd: true });
    await setMachine(TERMINAL_GROUP_PROTOCOL - 1);
    const older = await check();
    expect(older).toMatchObject({ machineId: machine.machineId, keeps: true });
    expect(older).not.toHaveProperty("groups");
    await setMachine(DESKTOP_PROTOCOL);
    expect(await check()).not.toHaveProperty("groups");
  });

  test("listing and closing a session's terminals reach a paused computer: neither is new work", () => {
    const agent = { id: crypto.randomUUID(), handle: "dev" };
    expect(isNewWork({ op: "terminal.list", agent, group: SESSION })).toBe(false);
    expect(isNewWork({ op: "terminal.end", agent, group: SESSION, terminalId: "AAAAAAAAAAAA" })).toBe(false);
    expect(isNewWork({ op: "stream.open", streamId: "s", kind: "terminal", cols: 80, rows: 24 })).toBe(true);
  });
});

/* ───────── the session's list and close ───────── */

const T1 = "AAAAAAAAAAA1";
const T2 = "AAAAAAAAAAA2";
const T3 = "AAAAAAAAAAA3";
const T4 = "AAAAAAAAAAA4";

/** Dev's code session on `machineId` (the agent's computer too), opened by `createdBy`, the owner and `readers` in it. */
async function codeSession(machineId: string, createdBy: string, readers: string[] = []) {
  await f.db.update(schema.agents).set({ machineId }).where(eq(schema.agents.id, f.agent.id));
  await f.db
    .update(schema.machines)
    .set({ protocol: TERMINAL_GROUP_PROTOCOL })
    .where(eq(schema.machines.id, machineId));
  const [channel] = await f.db
    .insert(schema.channels)
    .values({ orgId: f.org.id, name: "code-1a2b3c4d", kind: "code", visibility: "private", createdByUserId: createdBy })
    .returning();
  const channelId = channel?.id ?? "";
  const root = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId,
    author: { type: "person", userId: createdBy },
    body: "Code session",
  });
  const people = [...new Set([f.owner.id, createdBy, ...readers])];
  await f.db
    .insert(schema.channelMembers)
    .values([
      ...people.map((userId) => ({ orgId: f.org.id, channelId, userId })),
      { orgId: f.org.id, channelId, agentId: f.agent.id, autoReply: true },
    ]);
  const [row] = await f.db
    .insert(schema.codeSessions)
    .values({
      orgId: f.org.id,
      channelId,
      rootMessageId: root.id,
      agentId: f.agent.id,
      machineId,
      repo: "acme/app",
      repoDir: "repos/acme/app",
      title: "Fix the login",
      branch: "agentes/dev/fix-login-1a2b",
      worktreePath: ".worktrees/c-1a2b3c4d",
      worktreeState: "ready",
      createdBy,
    })
    .returning();
  if (!row) throw new Error("no session");
  return row;
}

/** A computer that answers the session's list with `terminals` and ends what `end` says. */
function terminalsHub(machineId: string, terminals: () => unknown[]) {
  const asked: { machineId: string; request: MachineRequest }[] = [];
  let ended = true;
  let failure: Error | null = null;
  const hub = {
    call: async (id: string, request: MachineRequest) => {
      asked.push({ machineId: id, request });
      if (failure) throw failure;
      if (request.op === "terminal.list") return { terminals: terminals(), max: 3, computer: { open: 7, max: 10 } };
      if (request.op === "terminal.end") return { ended };
      throw new Error(`unexpected ${request.op}`);
    },
  } as unknown as Pick<MachineCaller, "call">;
  return {
    hub,
    asked,
    machineId,
    endsNothing: () => {
      ended = false;
    },
    fail: (error: Error | null) => {
      failure = error;
    },
  };
}

/** A member who reads the session and drives its computer (they connected it and their role gives them computers). */
async function driver(name: string) {
  const user = await addMember(f.db, f.org.id, "member", name);
  const [role] = await f.db
    .insert(schema.orgRoles)
    .values({ orgId: f.org.id, name: "Computers", position: 1, permissions: ["own_computers"] })
    .returning();
  await f.db
    .insert(schema.organizationMemberRoles)
    .values({ orgId: f.org.id, userId: user.id, roleId: role?.id ?? "" });
  return user;
}

const errorOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    return error as Error & { code?: string };
  }
  throw new Error("expected an error");
};

describe("a session's terminals", () => {
  test("the list: by number, whose each is, the person's own names, the caps; one query for the names", async () => {
    f = await setup();
    const machine = await paired();
    const rui = await addMember(f.db, f.org.id, "member", "Rui");
    const row = await codeSession(machine.machineId, f.owner.id, [rui.id]);
    const stranger = crypto.randomUUID();
    const net = terminalsHub(machine.machineId, () => [
      { id: T2, label: "2", keep: `${f.owner.id}.tab-0002`, openedAt: 2_000, watched: true },
      { id: T1, label: "1", keep: `${rui.id}.tab-0001`, openedAt: 1_000, watched: false },
      { id: T3, label: "3", keep: null, openedAt: 3_000, watched: false },
      { id: T4, label: "4", keep: `${stranger}.tab-0004`, openedAt: 4_000, watched: false },
    ]);
    const list = await codeSessionTerminals({ db: f.db, hub: net.hub }, f.owner.id, f.org.id, row.id);
    expect(list).toEqual({
      supported: true,
      open: 4,
      max: 3,
      computer: { open: 7, max: 10 },
      terminals: [
        {
          id: T1,
          n: 1,
          mine: false,
          keep: null,
          by: { id: rui.id, name: "Rui" },
          watched: false,
          openedAt: new Date(1_000).toISOString(),
        },
        {
          id: T2,
          n: 2,
          mine: true,
          keep: "tab-0002",
          by: { id: f.owner.id, name: f.owner.name },
          watched: true,
          openedAt: new Date(2_000).toISOString(),
        },
        { id: T3, n: 3, mine: false, keep: null, by: null, watched: false, openedAt: new Date(3_000).toISOString() },
        // Nobody in the workspace by that id: no name, never theirs.
        { id: T4, n: 4, mine: false, keep: null, by: null, watched: false, openedAt: new Date(4_000).toISOString() },
      ],
    });
    // Asked in the session's own group, as the computer knows the agent.
    expect(net.asked).toEqual([
      {
        machineId: machine.machineId,
        request: {
          op: "terminal.list",
          agent: { id: f.agent.id, handle: "dev", name: "Dev" },
          group: row.id,
        },
      },
    ]);
    // A label that isn't a number: its place in the list.
    const odd = terminalsHub(machine.machineId, () => [
      { id: T1, label: "one", keep: null, openedAt: 1, watched: false },
    ]);
    expect((await codeSessionTerminals({ db: f.db, hub: odd.hub }, f.owner.id, f.org.id, row.id)).terminals[0]?.n).toBe(
      1,
    );
  });

  test("supported false, asking nothing: below the group protocol, after the agent moved, with no computer", async () => {
    f = await setup();
    const machine = await paired();
    const row = await codeSession(machine.machineId, f.owner.id);
    const net = terminalsHub(machine.machineId, () => []);
    const read = () => codeSessionTerminals({ db: f.db, hub: net.hub }, f.owner.id, f.org.id, row.id);
    const none = { supported: false, open: 0, max: 0, computer: { open: 0, max: 0 }, terminals: [] };
    await f.db
      .update(schema.machines)
      .set({ protocol: TERMINAL_GROUP_PROTOCOL - 1 })
      .where(eq(schema.machines.id, machine.machineId));
    expect(await read()).toEqual(none);
    await f.db
      .update(schema.machines)
      .set({ protocol: TERMINAL_GROUP_PROTOCOL })
      .where(eq(schema.machines.id, machine.machineId));
    // The agent now works on another computer: the session's terminals aren't there.
    const other = await pairMachine({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, { name: "Other" });
    await f.db
      .update(schema.machines)
      .set({ protocol: TERMINAL_GROUP_PROTOCOL })
      .where(eq(schema.machines.id, other.machineId));
    await f.db.update(schema.agents).set({ machineId: other.machineId }).where(eq(schema.agents.id, f.agent.id));
    expect(await read()).toEqual(none);
    await f.db.update(schema.agents).set({ machineId: null }).where(eq(schema.agents.id, f.agent.id));
    expect(await read()).toEqual(none);
    expect(net.asked).toEqual([]);
    // Ending one there is a terminal gone.
    const gone = await errorOf(endCodeSessionTerminal({ db: f.db, hub: net.hub }, f.owner.id, f.org.id, row.id, T1));
    expect(gone).toBeInstanceOf(NotFoundError);
    expect(gone.code).toBe("code_session.terminal_gone");
  });

  test("who sees them: a reader of the session who drives its computer; nobody else, and the computer isn't asked", async () => {
    f = await setup();
    const machine = await paired();
    const rui = await addMember(f.db, f.org.id, "member", "Rui");
    const lia = await addMember(f.db, f.org.id, "member", "Lia");
    const row = await codeSession(machine.machineId, f.owner.id, [rui.id]);
    const net = terminalsHub(machine.machineId, () => []);
    const deps = { db: f.db, hub: net.hub };
    // Lia isn't in the session's conversation.
    expect((await errorOf(codeSessionTerminals(deps, lia.id, f.org.id, row.id))).message).toBe(
      "Join this channel first",
    );
    expect(await errorOf(codeSessionTerminals(deps, lia.id, f.org.id, crypto.randomUUID()))).toBeInstanceOf(
      NotFoundError,
    );
    // Rui reads the session but didn't connect its computer.
    const notDriver = "Only the person who connected this computer can use it as the agent";
    expect((await errorOf(codeSessionTerminals(deps, rui.id, f.org.id, row.id))).message).toBe(notDriver);
    expect(await errorOf(endCodeSessionTerminal(deps, rui.id, f.org.id, row.id, T1))).toBeInstanceOf(ForbiddenError);
    expect(net.asked).toEqual([]);
  });

  test("the computer out of reach, paused or with no hub here is the session's computer offline", async () => {
    f = await setup();
    const machine = await paired();
    const row = await codeSession(machine.machineId, f.owner.id);
    const net = terminalsHub(machine.machineId, () => []);
    const offline = async (hub: Pick<MachineCaller, "call"> | null) => {
      const error = await errorOf(codeSessionTerminals({ db: f.db, hub }, f.owner.id, f.org.id, row.id));
      expect(error).toBeInstanceOf(ConflictError);
      expect(error.code).toBe("code_session.offline");
      const ending = await errorOf(endCodeSessionTerminal({ db: f.db, hub }, f.owner.id, f.org.id, row.id, T1));
      expect(ending.code).toBe("code_session.offline");
    };
    net.fail(new MachineOfflineError("Box", "connected"));
    await offline(net.hub);
    net.fail(new MachinePausedError("Box", null));
    await offline(net.hub);
    await offline(null);
    // Anything else the computer said stays what it was.
    net.fail(new MachineRequestError("internal", "boom"));
    expect(
      await errorOf(codeSessionTerminals({ db: f.db, hub: net.hub }, f.owner.id, f.org.id, row.id)),
    ).toBeInstanceOf(MachineRequestError);
    // An answer that isn't a list is the computer's fault, not an empty list.
    const junk = {
      call: async () => ({ terminals: "no" }),
    } as unknown as Pick<MachineCaller, "call">;
    expect(await errorOf(codeSessionTerminals({ db: f.db, hub: junk }, f.owner.id, f.org.id, row.id))).toBeInstanceOf(
      MachineRequestError,
    );
  });

  test("closing one: who opened it, who opened the session or an admin; always in the session's group", async () => {
    f = await setup();
    const machine = await paired();
    const dana = await driver("Dana");
    const rui = await addMember(f.db, f.org.id, "member", "Rui");
    const row = await codeSession(machine.machineId, rui.id, [dana.id]);
    // Dana connected the computer: she drives it, but neither opened the session nor is an admin.
    await f.db
      .update(schema.machines)
      .set({ pairedByUserId: dana.id })
      .where(eq(schema.machines.id, machine.machineId));
    const net = terminalsHub(machine.machineId, () => [
      { id: T1, label: "1", keep: `${dana.id}.tab-0001`, openedAt: 1, watched: true },
      { id: T2, label: "2", keep: `${rui.id}.tab-0002`, openedAt: 2, watched: false },
      { id: T3, label: "3", keep: null, openedAt: 3, watched: false },
    ]);
    const deps = { db: f.db, hub: net.hub };
    const end = (userId: string, id: string) => endCodeSessionTerminal(deps, userId, f.org.id, row.id, id);

    await end(dana.id, T1);
    expect(net.asked.map((a) => a.request)).toEqual([
      { op: "terminal.list", agent: { id: f.agent.id, handle: "dev", name: "Dev" }, group: row.id },
      { op: "terminal.end", agent: { id: f.agent.id, handle: "dev", name: "Dev" }, group: row.id, terminalId: T1 },
    ]);
    for (const id of [T2, T3]) {
      const refused = await errorOf(end(dana.id, id));
      expect(refused).toBeInstanceOf(ForbiddenError);
      expect(refused.code).toBe("code_session.terminal_not_yours");
    }
    // Not in the list: gone, nothing ended.
    const before = net.asked.length;
    expect((await errorOf(end(dana.id, T4))).code).toBe("code_session.terminal_gone");
    expect(net.asked.slice(before).map((a) => a.request.op)).toEqual(["terminal.list"]);
    // Not even an id: gone, nothing asked.
    const asked = net.asked.length;
    expect((await errorOf(end(dana.id, "not-an-id"))).code).toBe("code_session.terminal_gone");
    expect(net.asked).toHaveLength(asked);

    // Who opened the session, as the computer's driver too, closes any without a list; one already ended is gone.
    await f.db.update(schema.machines).set({ pairedByUserId: rui.id }).where(eq(schema.machines.id, machine.machineId));
    await f.db.insert(schema.organizationMemberRoles).values({
      orgId: f.org.id,
      userId: rui.id,
      roleId:
        (
          await f.db
            .select({ id: schema.orgRoles.id })
            .from(schema.orgRoles)
            .where(eq(schema.orgRoles.name, "Computers"))
        )[0]?.id ?? "",
    });
    const mark = net.asked.length;
    await end(rui.id, T3);
    expect(net.asked.slice(mark).map((a) => a.request)).toEqual([
      { op: "terminal.end", agent: { id: f.agent.id, handle: "dev", name: "Dev" }, group: row.id, terminalId: T3 },
    ]);
    net.endsNothing();
    const gone = await errorOf(end(rui.id, T3));
    expect(gone).toBeInstanceOf(NotFoundError);
    expect(gone.code).toBe("code_session.terminal_gone");
  });

  test("an admin who drives the computer closes another person's terminal without a list", async () => {
    f = await setup();
    const machine = await paired();
    const rui = await addMember(f.db, f.org.id, "member", "Rui");
    // Opened by Rui; the owner (an admin, who connected the computer) closes Rui's terminal.
    const row = await codeSession(machine.machineId, rui.id);
    const net = terminalsHub(machine.machineId, () => [
      { id: T1, label: "1", keep: `${rui.id}.tab-0001`, openedAt: 1, watched: true },
    ]);
    await endCodeSessionTerminal({ db: f.db, hub: net.hub }, f.owner.id, f.org.id, row.id, T1);
    expect(net.asked.map((a) => a.request.op)).toEqual(["terminal.end"]);
  });
});
