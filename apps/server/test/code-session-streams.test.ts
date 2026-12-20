import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  DESKTOP_PROTOCOL,
  OWN_TERMINAL_GROUP,
  PHONE_SCREEN_PROTOCOL,
  type RunnerInfo,
  STREAM_CLOSE,
  TERMINAL_CWD_PROTOCOL,
  TERMINAL_GROUP_PROTOCOL,
} from "@agenteschat/adapters";
import { eq, schema } from "@agenteschat/db";
import {
  type Browser,
  browser,
  createTestServer,
  joinByInvitation,
  listen,
  ORIGIN,
  pairComputer,
  seedOrg,
  signUp,
  type TestServer,
  upgradeStatus,
} from "./harness";

/**
 * A code session's sockets (ADR 0215): its terminal counts among the session's terminals on a computer that counts
 * them by group (§4), and a phone's screen named with the session (`session=`) may be watched on the session's consent
 * (§18). The address is checked before the upgrade.
 */

let t: TestServer;
let server: ReturnType<typeof listen>;
beforeEach(async () => {
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true" } });
  server = listen(t);
});
afterEach(async () => {
  // Bun never resolves stop(true) after the server itself closed a socket whose client lives in the same process.
  await Promise.race([server.stop(true), Bun.sleep(500)]);
  await t.close();
});

const ACCESS = { folders: [], tools: { claude: false, codex: false, commands: true, desktop: true, terminal: true } };
const RUNNER = {
  version: "0.9.0",
  protocol: DESKTOP_PROTOCOL,
  os: "linux",
  arch: "x64",
  hostname: "box",
  workspace: "/srv/agentes",
  exec: true,
  access: ACCESS,
  desktop: { available: true, width: 1280, height: 800 },
  terminal: { available: true },
};

const base = () => `ws://127.0.0.1:${server.port}`;

async function until(done: () => boolean | Promise<boolean>, what = "condition") {
  for (let i = 0; i < 250; i++) {
    if (await done()) return;
    await Bun.sleep(20);
  }
  throw new Error(`timed out waiting for ${what}`);
}

const userIdOf = async (email: string) =>
  (await t.db.select().from(schema.users).where(eq(schema.users.email, email)))[0]?.id ?? "";

/** The owner's workspace, its agent on a Linux computer the owner paired, and Ana, a member. */
async function seeded() {
  const owner = browser(t);
  await signUp(owner, "owner@example.com");
  const org = await seedOrg(owner);
  const api = (path: string, init?: Parameters<Browser>[1]) =>
    owner(`/api/app/organizations/${org.orgId}${path}`, init);
  const machine = await pairComputer(t, api, { os: "linux", arch: "x64", hostname: "box", version: "0.9.0" });
  await t.db.update(schema.agents).set({ machineId: machine.machineId }).where(eq(schema.agents.id, org.agentId));
  const ana = await joinByInvitation(t, owner, org.orgId, "ana@example.com");
  const ids = { owner: await userIdOf("owner@example.com"), ana: await userIdOf("ana@example.com") };
  const terminal = `${base()}/api/terminal?orgId=${org.orgId}&agentId=${org.agentId}&cols=80&rows=24`;
  return { owner, ana, ids, org, machine, terminal };
}

/** A runner on real sockets: each `stream.open` dials a data socket, says hello and answers once it is ready. */
async function connectRunner(token: string, hello: Partial<RunnerInfo> = {}) {
  const ws = new WebSocket(`${base()}/api/machines/connect`);
  const opened: Record<string, unknown>[] = [];
  const data: { socket: WebSocket; ready: boolean }[] = [];
  const welcome = new Promise<void>((resolve, reject) => {
    ws.onmessage = (e) => {
      const frame = JSON.parse(String(e.data)) as Record<string, unknown>;
      if (frame.type === "welcome") resolve();
      if (frame.type === "ping") ws.send(JSON.stringify({ type: "pong", at: frame.at }));
      if (frame.type !== "request" || frame.op !== "stream.open") return;
      opened.push(frame);
      const socket = new WebSocket(`${base()}/api/machines/stream`);
      const link = { socket, ready: false };
      data.push(link);
      socket.onopen = () => socket.send(JSON.stringify({ type: "stream.hello", token, streamId: frame.streamId }));
      socket.onmessage = (m) => {
        if (m.data !== '{"type":"stream.ready"}') return;
        link.ready = true;
        ws.send(JSON.stringify({ type: "result", id: frame.id, ok: true, data: { opened: true } }));
      };
    };
    ws.onclose = (e) => reject(new Error(`closed ${e.code}`));
  });
  await new Promise<void>((resolve) => {
    ws.onopen = () => resolve();
  });
  ws.send(JSON.stringify({ type: "hello", token, ...RUNNER, ...hello }));
  await welcome;
  return { ws, opened, data };
}

/** A person's stream socket: how it closed. */
function openViewer(url: string, person: Browser) {
  const socket = new WebSocket(url, { headers: { origin: ORIGIN, cookie: person.cookie() } } as unknown as string[]);
  const viewer = { socket, closed: null as { code: number; reason: string } | null };
  socket.onclose = (e) => {
    viewer.closed = { code: e.code, reason: e.reason };
  };
  return viewer;
}

/** A code session of the agent's on its computer, its worktree ready, read by `members`; `devices`: the phones it shows. */
async function codeSession(
  w: Awaited<ReturnType<typeof seeded>>,
  members: string[],
  devices: schema.CodeSessionDevice[] = [],
) {
  const { orgId, agentId } = w.org;
  const id = crypto.randomUUID();
  const [channel] = await t.db
    .insert(schema.channels)
    .values({ orgId, name: `code-${id.slice(-8)}`, kind: "code", visibility: "private", createdByUserId: w.ids.owner })
    .returning({ id: schema.channels.id });
  const channelId = channel?.id ?? "";
  const [root] = await t.db
    .insert(schema.messages)
    .values({ orgId, channelId, authorType: "person", authorUserId: w.ids.owner, body: "Code session" })
    .returning({ id: schema.messages.id });
  await t.db.insert(schema.channelMembers).values(members.map((userId) => ({ orgId, channelId, userId })));
  await t.db.insert(schema.codeSessions).values({
    id,
    orgId,
    channelId,
    rootMessageId: root?.id ?? "",
    agentId,
    machineId: w.machine.machineId,
    repo: "acme/rockets",
    repoDir: "repos/acme/rockets",
    title: "Fix the countdown",
    worktreePath: ".worktrees/c-1a2b3c4d",
    worktreeState: "ready",
    createdBy: w.ids.owner,
    devices,
  });
  return id;
}

test("a code session's terminal counts among the session's on a computer that counts by group; any other among the agent's own", async () => {
  const w = await seeded();
  const sessionId = await codeSession(w, [w.ids.owner]);
  const runner = await connectRunner(w.machine.token, { protocol: TERMINAL_GROUP_PROTOCOL });

  // The group is the session's id as stored, however the address spelled it.
  openViewer(`${w.terminal}&session=${sessionId.toUpperCase()}`, w.owner);
  await until(() => runner.data[0]?.ready === true, "the session terminal's data socket");
  expect(runner.opened[0]).toMatchObject({
    op: "stream.open",
    kind: "terminal",
    cwd: ".worktrees/c-1a2b3c4d",
    group: sessionId,
  });
  openViewer(w.terminal, w.owner);
  await until(() => runner.data[1]?.ready === true, "the own terminal's data socket");
  expect(runner.opened[1]).toMatchObject({ kind: "terminal", group: OWN_TERMINAL_GROUP });
  expect(runner.opened[1]).not.toHaveProperty("cwd");
  runner.ws.close();
});

test("a computer that counts terminals by agent alone gets no group", async () => {
  const w = await seeded();
  const sessionId = await codeSession(w, [w.ids.owner]);
  const runner = await connectRunner(w.machine.token, { protocol: TERMINAL_CWD_PROTOCOL });
  openViewer(`${w.terminal}&session=${sessionId}`, w.owner);
  await until(() => runner.data[0]?.ready === true, "the data socket");
  expect(runner.opened[0]).toMatchObject({ kind: "terminal", cwd: ".worktrees/c-1a2b3c4d" });
  expect(runner.opened[0]).not.toHaveProperty("group");
  runner.ws.close();
});

test("a phone's screen in a code session: the session checked before the upgrade, then watching on the session's consent", async () => {
  const w = await seeded();
  const pixel = {
    platform: "android",
    serial: "emulator-5554",
    kind: "emulator",
    model: "Pixel 8",
    osVersion: "16",
    state: "ready",
  } as const;
  const runner = await connectRunner(w.machine.token, { protocol: PHONE_SCREEN_PROTOCOL, phones: [pixel] });
  let phoneId = "";
  await until(async () => {
    const [row] = await t.db.select().from(schema.machinePhones).where(eq(schema.machinePhones.orgId, w.org.orgId));
    phoneId = row?.id ?? "";
    return phoneId !== "";
  }, "the phone's row");
  const url = (mode: "watch" | "control", session?: string) =>
    `${base()}/api/phone-screen?orgId=${w.org.orgId}&phoneId=${phoneId}&mode=${mode}${session ? `&session=${session}` : ""}`;
  const shown: schema.CodeSessionDevice = {
    phoneId,
    addedBy: { type: "person", id: w.ids.owner },
    at: new Date().toISOString(),
  };
  const withAna = await codeSession(w, [w.ids.owner, w.ids.ana], [shown]);
  const ownerOnly = await codeSession(w, [w.ids.owner], [shown]);
  const cookie = w.ana.cookie();

  // Before the upgrade: an id that isn't one, a session that doesn't exist, one she doesn't read.
  expect(await upgradeStatus(url("watch", "c1"), { origin: ORIGIN, cookie })).toBe(400);
  expect(await upgradeStatus(url("watch", crypto.randomUUID()), { origin: ORIGIN, cookie })).toBe(404);
  expect(await upgradeStatus(url("watch", ownerOnly), { origin: ORIGIN, cookie })).toBe(403);

  // Only its owner may use it: Ana, in the session, is refused while the session has no consent for it.
  const before = openViewer(url("watch", withAna), w.ana);
  await until(() => before.closed !== null, "the refusal");
  expect(before.closed?.code).toBe(STREAM_CLOSE.forbidden);

  // Its owner allowed it for the session: Ana watches there, never without the session, never in control.
  const now = new Date();
  await t.db.insert(schema.deviceAccessRequests).values({
    orgId: w.org.orgId,
    machineId: w.machine.machineId,
    phoneId,
    requesterUserId: w.ids.owner,
    agentId: w.org.agentId,
    codeSessionId: withAna,
    status: "once",
    decidedByUserId: w.ids.owner,
    decidedAt: now,
    expiresAt: new Date(now.getTime() + 24 * 3_600_000),
  });
  const watching = openViewer(url("watch", withAna), w.ana);
  await until(() => runner.data[0]?.ready === true, "the watcher's data socket");
  expect(runner.opened[0]).toMatchObject({ op: "stream.open", kind: "phone", mode: "watch", phoneId });
  expect(runner.opened[0]).not.toHaveProperty("codeSessionId");
  expect(watching.closed).toBeNull();
  const alone = openViewer(url("watch"), w.ana);
  await until(() => alone.closed !== null, "the refusal without the session");
  expect(alone.closed?.code).toBe(STREAM_CLOSE.forbidden);
  const control = openViewer(url("control", withAna), w.ana);
  await until(() => control.closed !== null, "the refusal of control");
  expect(control.closed?.code).toBe(STREAM_CLOSE.forbidden);
  expect(runner.opened).toHaveLength(1);
  watching.socket.close();
  runner.ws.close();
});
