import { afterEach, expect, test } from "bun:test";
import { MACHINE_PROTOCOL_VERSION, type ServerFrame } from "@agenteschat/adapters";
import { and, eq, schema } from "@agenteschat/db";
import { browser, createTestServer, pairComputer, seedOrg, signUp, type TestServer } from "./harness";

/**
 * A computer turn in a code session's worktree (ADR 0215 §15): one writer at a time. The turn whose run holds the
 * session's write works there; a turn while another run of the session holds it only reads (plan), and so does a
 * "Files only" agent's, which then gets the locked turn.
 */

let t: TestServer;
afterEach(() => t.close());

const RUNNER = {
  hostname: "mac",
  os: "darwin",
  arch: "arm64",
  version: "0.5.0",
  protocol: MACHINE_PROTOCOL_VERSION,
  workspace: "/Users/w/agentes",
};

type Turn = Extract<ServerFrame, { type: "request"; op: "brain.turn" }>;

/** A connected runner that ends every brain turn at once and keeps what each one asked for. */
function fakeRunner() {
  const hub = t.engine.machineHub;
  const turns: Turn[] = [];
  const reply = (frame: unknown) => hub.message(conn, JSON.stringify(frame));
  const conn = hub.open({
    send(text: string) {
      const frame = JSON.parse(text) as ServerFrame;
      if (frame.type !== "request") return;
      setTimeout(() => {
        const ok = (data: unknown) => void reply({ type: "result", id: frame.id, ok: true, data });
        if (frame.op === "brain.turn") {
          turns.push(frame);
          const final = { type: "done", text: "ok", session: { id: frame.session.id } };
          return void reply({ type: "brain.done", runId: frame.runId }).then(() => ok({ runId: frame.runId, final }));
        }
        return ok({ size: 0 });
      }, 1);
    },
    close() {},
  });
  const executors = {
    claude: { version: "2.1.300 (Claude Code)", loggedIn: true, authMethod: "claude.ai", plan: "max" },
  };
  return { turns, hello: (token: string) => reply({ type: "hello", token, ...RUNNER, exec: true, executors }) };
}

/**
 * The owner's Claude Code agent on their computer (choosing the brain grants Run code), with a code session there, its
 * worktree ready. `filesOnly`: its Run code swapped for "Files only".
 */
async function world(filesOnly = false) {
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true" } });
  const owner = browser(t);
  await signUp(owner, "owner@example.com");
  const { orgId, agentId } = await seedOrg(owner);
  const api = (path: string, init?: Parameters<typeof owner>[1]) =>
    owner(`/api/app/organizations/${orgId}${path}`, init);
  const paired = await pairComputer(t, api, { ...RUNNER, exec: true }, { name: "MacBook" });
  await api(`/agents/${agentId}/computer/target`, { method: "PUT", json: { machineId: paired.machineId } });
  const runner = fakeRunner();
  await runner.hello(paired.token);
  expect((await api(`/agents/${agentId}/brain`, { method: "PUT", json: { brain: "claude_code" } })).status).toBe(200);
  if (filesOnly) {
    await t.db
      .delete(schema.agentScopes)
      .where(and(eq(schema.agentScopes.agentId, agentId), eq(schema.agentScopes.scope, "sandbox:run")));
    await t.db.insert(schema.agentScopes).values({ orgId, agentId, scope: "sandbox:files" });
  }

  const [user] = await t.db.select().from(schema.users).where(eq(schema.users.email, "owner@example.com"));
  const userId = user?.id ?? "";
  const id = crypto.randomUUID();
  const [channel] = await t.db
    .insert(schema.channels)
    .values({ orgId, name: `code-${id.slice(-8)}`, kind: "code", visibility: "private", createdByUserId: userId })
    .returning({ id: schema.channels.id });
  const channelId = channel?.id ?? "";
  const [root] = await t.db
    .insert(schema.messages)
    .values({
      orgId,
      channelId,
      authorType: "person",
      authorUserId: userId,
      body: "Code session: Fix the countdown",
      meta: { codeSession: { sessionId: id, repo: "acme/rockets", title: "Fix the countdown" } },
    })
    .returning({ id: schema.messages.id });
  await t.db.insert(schema.channelMembers).values([
    { orgId, channelId, userId },
    { orgId, channelId, agentId, autoReply: true },
  ]);
  await t.db.insert(schema.codeSessions).values({
    id,
    orgId,
    channelId,
    rootMessageId: root?.id ?? "",
    agentId,
    machineId: paired.machineId,
    repo: "acme/rockets",
    repoDir: "repos/acme/rockets",
    title: "Fix the countdown",
    branch: "agentes/dev/fix-the-countdown-1a2b",
    worktreePath: ".worktrees/c-1a2b3c4d",
    worktreeState: "ready",
    createdBy: userId,
  });

  /** A message to the agent in the session's channel: the turn it started on the computer. */
  const ask = async (body: string) => {
    const before = runner.turns.length;
    expect((await api(`/channels/${channelId}/messages`, { json: { body } })).status).toBe(201);
    for (let i = 0; i < 5; i++) await t.drain();
    expect(runner.turns.length).toBe(before + 1);
    return runner.turns.at(-1);
  };
  /** Another run of the session's agent, in another of its threads, that holds the session's write. */
  const holdWrite = async () => {
    const [other] = await t.db
      .insert(schema.messages)
      .values({ orgId, channelId, authorType: "person", authorUserId: userId, body: "Elsewhere in the session" })
      .returning({ id: schema.messages.id });
    const [run] = await t.db
      .insert(schema.agentRuns)
      .values({
        orgId,
        agentId,
        channelId,
        threadRootId: other?.id ?? "",
        triggerMessageId: other?.id ?? "",
        trigger: "mention",
        hop: 1,
        status: "waiting_approval",
      })
      .returning({ id: schema.agentRuns.id });
    await t.db
      .update(schema.codeSessions)
      .set({ writerRunId: run?.id ?? "" })
      .where(eq(schema.codeSessions.id, id));
    return run?.id ?? "";
  };
  const writer = async () =>
    (
      await t.db
        .select({ writerRunId: schema.codeSessions.writerRunId })
        .from(schema.codeSessions)
        .where(and(eq(schema.codeSessions.orgId, orgId), eq(schema.codeSessions.id, id)))
    )[0]?.writerRunId ?? null;
  return { ask, holdWrite, writer };
}

test("a code session's turn works there while its run holds the write, and only reads while another run does", async () => {
  const { ask, holdWrite, writer } = await world();

  // Nobody writes: the turn's run takes the write, and works on the agent's own branches.
  const first = await ask("@dev fix the countdown");
  expect(first?.permissions).toEqual({ mode: "work", branchPrefix: "agentes/dev/" });
  expect(await writer()).toBe(first?.runId ?? "");

  // Another run of the session holds it (waiting on an approval): this turn plans, on the same branches.
  const holder = await holdWrite();
  const second = await ask("@dev what changed?");
  expect(second?.permissions).toEqual({ mode: "plan", branchPrefix: "agentes/dev/" });
  expect(await writer()).toBe(holder);
});

test('a "Files only" Claude Code turn in a code session keeps its file tools while it writes, and gets the locked turn while it only reads', async () => {
  const { ask, holdWrite } = await world(true);
  expect((await ask("@dev fix the countdown"))?.permissions).toEqual({ mode: "files" });
  await holdWrite();
  expect((await ask("@dev what changed?"))?.permissions).toEqual({ mode: "chat" });
});
