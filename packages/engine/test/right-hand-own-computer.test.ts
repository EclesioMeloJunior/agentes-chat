import { afterEach, expect, test } from "bun:test";
import type { ServerFrame } from "@agenteschat/adapters";
import { and, eq, schema } from "@agenteschat/db";
import {
  ensureRightHand,
  ForbiddenError,
  insertMessage,
  listMachines,
  type MachineHub,
  machineAgents,
  NotFoundError,
  openPersonAgentDm,
  RIGHT_HAND,
  removeMachine,
  rightHandPlaceView,
  SHARED_SEAT,
  seatOf,
  seatPlace,
  seatPlaceOf,
  setRightHandPlace,
  type ToolContext,
  viewerScope,
} from "../src";
import { addMember, type Fixture, setup } from "./fixtures";
import { fakeRunner, pairMachine } from "./machine-fixtures";

/**
 * A person's own place of the right hand on a computer they connected (ADR 0175, amendment of 2026-12-02): only what
 * they ask in their own DM works there, the shared place never leaves the workspace's computer, and the place falls
 * back to the workspace's when that computer is gone or their role loses `own_computers`.
 */

let f: Fixture;
afterEach(async () => {
  await f?.close();
});

const ACCESS = {
  folders: [],
  tools: { claude: true, codex: true, commands: true, browser: true, desktop: true, terminal: true },
};

type Request = Extract<ServerFrame, { type: "request" }>;

/** A computer `userId` paired, its runner connected; `kind` `host`: the workspace's own. */
async function computer(userId: string, name: string, kind: "host" | "connected" = "connected", system = false) {
  const hub = f.machineHub as MachineHub;
  const paired = await pairMachine({ db: f.db, pubsub: f.pubsub }, userId, f.org.id, { name });
  const executors = { desktop: { available: true }, ...(system ? { mode: "system" as const } : {}) };
  await f.db
    .update(schema.machines)
    .set({ kind, executors, access: ACCESS as never })
    .where(eq(schema.machines.id, paired.machineId));
  const ran: (string | undefined)[] = [];
  const runner = fakeRunner(hub, {
    exec(req) {
      ran.push(req.agent?.id);
      return { exitCode: 0, stdout: "ok\n", stderr: "" };
    },
  });
  await runner.hello(paired.token, { ...executors, access: ACCESS });
  const requests = () => runner.sent.filter((frame): frame is Request => frame.type === "request");
  return { machineId: paired.machineId, ran, runner, requests };
}

async function start() {
  f = await setup({ machines: true, reply: () => ({ chunks: ["ok"] }) });
  await ensureRightHand(f.db, f.org.id);
  const [lodi] = await f.db
    .select()
    .from(schema.agents)
    .where(and(eq(schema.agents.orgId, f.org.id), eq(schema.agents.builtin, RIGHT_HAND)));
  if (!lodi) throw new Error("no right hand");
  const bia = await addMember(f.db, f.org.id, "member", "Bia");
  return { lodi, bia };
}

/** A run of the right hand on what `userId` wrote in `channelId` (their own DM with it when left out). */
async function lodiRun(lodiId: string, userId: string, channelId?: string): Promise<ToolContext> {
  const place = channelId ?? (await openPersonAgentDm(f.db, f.org.id, userId, lodiId)).id;
  const trigger = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: place,
    author: { type: "person", userId },
    body: "run it",
  });
  const [run] = await f.db
    .insert(schema.agentRuns)
    .values({
      orgId: f.org.id,
      agentId: lodiId,
      channelId: place,
      threadRootId: trigger.id,
      triggerMessageId: trigger.id,
      trigger: "mention",
      hop: 1,
      status: "running",
    })
    .returning();
  if (!run) throw new Error("no run");
  return {
    db: f.db,
    orgId: f.org.id,
    agentId: lodiId,
    runId: run.id,
    channelId: place,
    threadRootId: trigger.id,
    triggerMessageId: trigger.id,
  };
}

const runCode = async (ctx: ToolContext) => {
  const outcome = await f.tools?.invoke(ctx, {
    toolUseId: crypto.randomUUID(),
    name: "run_code",
    input: { language: "bash", code: "echo hi" },
  });
  if (outcome?.type !== "result") throw new Error(`expected a result, got ${outcome?.type}`);
  return outcome.output;
};

const seatId = async (userId: string) => (await seatOf(f.db, f.org.id, userId))?.id as string;

const everyone = (keys: string[]) =>
  f.db
    .update(schema.orgRoles)
    .set({ permissions: keys })
    .where(and(eq(schema.orgRoles.orgId, f.org.id), eq(schema.orgRoles.kind, "everyone")));

test("her own DM works on the computer she picked; channels and others' DMs stay on the workspace's", async () => {
  const { lodi, bia } = await start();
  const home = await computer(f.owner.id, "Server", "host");
  const mac = await computer(bia.id, "Bia's Mac");

  const view = await setRightHandPlace({ db: f.db, pubsub: f.pubsub }, bia.id, f.org.id, mac.machineId);
  expect(view.current).toEqual({ machineId: mac.machineId, own: true });
  expect(view.computers).toEqual([
    { machineId: mac.machineId, name: "Bia's Mac", os: "linux", online: true, audience: "owner" },
  ]);

  const hers = await lodiRun(lodi.id, bia.id);
  expect((await runCode(hers)).isError).toBeFalsy();
  expect(mac.ran).toEqual([await seatId(bia.id)]);
  expect(await seatPlace(f.db, { ...hers, id: hers.runId })).toEqual({ state: "own", oneUser: true });

  // The owner's DM, a channel, and anything in her DM she didn't ask for stay on the workspace's computer.
  expect((await runCode(await lodiRun(lodi.id, f.owner.id))).isError).toBeFalsy();
  expect((await runCode(await lodiRun(lodi.id, bia.id, f.general.id))).isError).toBeFalsy();
  expect(home.ran).toEqual([await seatId(f.owner.id), await seatId(SHARED_SEAT)]);
  expect(mac.ran).toHaveLength(1);

  // Each computer lists only the seats that sit on it: hers on her Mac, nobody else's and never the shared one.
  expect((await machineAgents(f.db, f.org.id, mac.machineId)).map((a) => a.id)).toEqual([await seatId(bia.id)]);
  const onHome = (await machineAgents(f.db, f.org.id, home.machineId)).map((a) => a.id);
  expect(onHome).not.toContain(await seatId(bia.id));
  expect(onHome).toContain(await seatId(SHARED_SEAT));

  // What she opens of it is her place on her Mac; the apps find the right hand on her Mac for her alone.
  expect(await viewerScope(f.db, f.org.id, lodi.id, bia.id)).toMatchObject({
    machineId: mac.machineId,
    scope: { id: await seatId(bia.id) },
  });
  const hersListed = await listMachines(f.db, bia.id, f.org.id);
  expect(hersListed.find((m) => m.id === mac.machineId)?.agents.map((a) => a.id)).toContain(lodi.id);
  expect(hersListed.find((m) => m.id === home.machineId)?.agents.map((a) => a.id)).not.toContain(lodi.id);
  const ownerListed = await listMachines(f.db, f.owner.id, f.org.id);
  expect(ownerListed.find((m) => m.id === home.machineId)?.agents.map((a) => a.id)).toContain(lodi.id);

  // Back to the workspace's: her place there again, and her Mac keeps nothing of hers listed.
  await setRightHandPlace({ db: f.db, pubsub: f.pubsub }, bia.id, f.org.id, null);
  expect((await runCode(await lodiRun(lodi.id, bia.id))).isError).toBeFalsy();
  expect(home.ran.at(-1)).toBe(await seatId(bia.id));
  expect(await machineAgents(f.db, f.org.id, mac.machineId)).toEqual([]);
});

test("only a computer she connected, kept to one user and not the workspace's, and only with her role's key", async () => {
  const { bia } = await start();
  await computer(f.owner.id, "Server", "host");
  const owners = await computer(f.owner.id, "Owner's laptop");
  const linux = await computer(bia.id, "Bia's server", "connected", true);
  const marked = await computer(bia.id, "Bia's old Mac");
  await f.db.update(schema.machines).set({ belongsToWorkspace: true }).where(eq(schema.machines.id, marked.machineId));
  const mac = await computer(bia.id, "Bia's Mac");
  const set = (machineId: string) => setRightHandPlace({ db: f.db, pubsub: f.pubsub }, bia.id, f.org.id, machineId);

  for (const other of [owners, linux, marked]) await expect(set(other.machineId)).rejects.toBeInstanceOf(NotFoundError);
  expect((await rightHandPlaceView(f.db, bia.id, f.org.id)).computers.map((m) => m.name)).toEqual(["Bia's Mac"]);

  await everyone(["read"]);
  await expect(set(mac.machineId)).rejects.toBeInstanceOf(ForbiddenError);
  expect((await rightHandPlaceView(f.db, bia.id, f.org.id)).canPick).toBe(false);
});

test("picked by itself at first use and saved: a workspace computer added later takes nothing away", async () => {
  const { lodi, bia } = await start();
  const mac = await computer(bia.id, "Bia's Mac");
  // Open to others: never picked by itself.
  const shared = await computer(bia.id, "Bia's shared box");
  await f.db
    .update(schema.machines)
    .set({ audienceMode: "everyone", lastSeenAt: new Date(Date.now() + 1000) })
    .where(eq(schema.machines.id, shared.machineId));

  expect(await seatPlaceOf(f.db, f.org.id, bia.id)).toMatchObject({ machineId: mac.machineId, own: true });
  expect((await runCode(await lodiRun(lodi.id, bia.id))).isError).toBeFalsy();
  expect(mac.ran).toEqual([await seatId(bia.id)]);
  const [row] = await f.db.select().from(schema.rightHandSeats).where(eq(schema.rightHandSeats.userId, bia.id));
  expect(row?.machineId).toBe(mac.machineId);

  // The owner has no computer of their own: no place at all until the workspace has one.
  expect((await seatPlaceOf(f.db, f.org.id, f.owner.id)).machineId).toBeNull();
  const home = await computer(f.owner.id, "Server", "host");
  expect((await seatPlaceOf(f.db, f.org.id, f.owner.id)).machineId).toBe(home.machineId);
  expect((await runCode(await lodiRun(lodi.id, bia.id))).isError).toBeFalsy();
  expect(mac.ran).toHaveLength(2);
  expect(home.ran).toEqual([]);
});

test("back on the workspace's computer, saying why, when hers is removed or her role loses the key", async () => {
  const { lodi, bia } = await start();
  const home = await computer(f.owner.id, "Server", "host");
  const mac = await computer(bia.id, "Bia's Mac");
  await setRightHandPlace({ db: f.db, pubsub: f.pubsub }, bia.id, f.org.id, mac.machineId);

  await everyone(["read"]);
  expect(await rightHandPlaceView(f.db, bia.id, f.org.id)).toMatchObject({
    current: { machineId: home.machineId, own: false },
    fallback: { reason: "role", name: "Bia's Mac" },
  });
  expect((await runCode(await lodiRun(lodi.id, bia.id))).isError).toBeFalsy();
  expect(home.ran).toEqual([await seatId(bia.id)]);
  expect(mac.ran).toEqual([]);

  await everyone(["read", "own_computers"]);
  expect((await rightHandPlaceView(f.db, bia.id, f.org.id)).current).toEqual({ machineId: mac.machineId, own: true });

  const [row] = await f.db.select().from(schema.machines).where(eq(schema.machines.id, mac.machineId));
  if (!row) throw new Error("no machine");
  await removeMachine({ db: f.db, pubsub: f.pubsub }, row, { type: "person", id: bia.id });
  expect(await rightHandPlaceView(f.db, bia.id, f.org.id)).toMatchObject({
    current: { machineId: home.machineId, own: false },
    fallback: { reason: "gone", name: "Bia's Mac" },
  });
  expect((await runCode(await lodiRun(lodi.id, bia.id))).isError).toBeFalsy();
  expect(home.ran.at(-1)).toBe(await seatId(bia.id));
});
