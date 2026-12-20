import { MACHINE_PROTOCOL_VERSION, type MachineRequest } from "@agenteschat/adapters";
import { eq, schema } from "@agenteschat/db";
import {
  type CodeSessionMeta,
  type CodeSessionRow,
  insertMessage,
  type MachineCaller,
  type MachineCallOptions,
  type MachineStatus,
  queueMachineTask,
} from "../src";
import type { Fixture } from "./fixtures";
import { pairMachine, RUNNER } from "./machine-fixtures";

/**
 * Code sessions as the engine leaves them (ADR 0215), for the tests of their work: a session's row with its
 * conversation, more conversations, runs in them, and a computer that answers as told.
 */

export const WORKTREE = ".worktrees/c-1a2b3c4d";
export const BRANCH = "agentes/dev/fix-login-1a2b";
export const BASE_SHA = "0123456789abcdef0123456789abcdef01234567";

/** A computer paired by the owner, at `protocol` (as its last hello said). */
export async function pairedComputer(f: Fixture, name = "Mac", protocol = MACHINE_PROTOCOL_VERSION) {
  const paired = await pairMachine({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, {
    name,
    ...RUNNER,
    exec: true,
  });
  await f.db.update(schema.machines).set({ protocol }).where(eq(schema.machines.id, paired.machineId));
  return paired.machineId;
}

/** `f`'s agent works on `machineId` now. */
export const agentOn = (f: Fixture, machineId: string | null) =>
  f.db.update(schema.agents).set({ machineId }).where(eq(schema.agents.id, f.agent.id));

export interface SessionOptions {
  machineId: string | null;
  worktreeState?: "preparing" | "ready" | "failed" | "removed";
  repo?: string;
  title?: string;
  agentId?: string;
  patch?: Partial<CodeSessionRow>;
}

/**
 * Dev's session as `createCodeSession` writes it: its `code` conversation with the owner and the agent in it, the
 * root (never shown) and the row, with the root's created_at (one transaction there), its worktree ready unless said.
 */
export async function codeSession(f: Fixture, options: SessionOptions): Promise<CodeSessionRow> {
  const id = Bun.randomUUIDv7();
  const repo = options.repo ?? "acme/app";
  const title = options.title ?? "Fix the login";
  const agentId = options.agentId ?? f.agent.id;
  const [channel] = await f.db
    .insert(schema.channels)
    .values({
      orgId: f.org.id,
      name: `code-${id.slice(-8)}`,
      kind: "code",
      visibility: "private",
      createdByUserId: f.owner.id,
    })
    .returning();
  if (!channel) throw new Error("no channel");
  const root = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: channel.id,
    author: { type: "person", userId: f.owner.id },
    body: `Code session: ${title}`,
    meta: { codeSession: { sessionId: id, repo, title } satisfies CodeSessionMeta },
  });
  await f.db.insert(schema.channelMembers).values([
    { orgId: f.org.id, channelId: channel.id, userId: f.owner.id },
    { orgId: f.org.id, channelId: channel.id, agentId, autoReply: true },
  ]);
  const [row] = await f.db
    .insert(schema.codeSessions)
    .values({
      id,
      orgId: f.org.id,
      channelId: channel.id,
      rootMessageId: root.id,
      agentId,
      machineId: options.machineId,
      repo,
      repoDir: `repos/${repo}`,
      title,
      branch: BRANCH,
      baseBranch: "main",
      baseSha: BASE_SHA,
      worktreePath: WORKTREE,
      worktreeState: options.worktreeState ?? "ready",
      createdBy: f.owner.id,
      createdAt: root.createdAt,
      updatedAt: root.createdAt,
      ...options.patch,
    })
    .returning();
  if (!row) throw new Error("no session");
  return row;
}

/** Conversation `n` of the session, as `createCodeConversation` writes its root, and the session's count with it. */
export async function conversationRoot(f: Fixture, row: CodeSessionRow, n: number) {
  const root = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: row.channelId,
    author: { type: "person", userId: f.owner.id },
    body: `Code session: ${row.title} · conversation ${n}`,
    meta: { codeSession: { sessionId: row.id, repo: row.repo, title: row.title, conversation: n } },
  });
  await f.db.update(schema.codeSessions).set({ conversations: n }).where(eq(schema.codeSessions.id, row.id));
  return root.id;
}

/** The session's row as it is now. */
export async function sessionNow(f: Fixture, id: string): Promise<CodeSessionRow> {
  const [row] = await f.db.select().from(schema.codeSessions).where(eq(schema.codeSessions.id, id));
  if (!row) throw new Error("no session");
  return row;
}

/** A run of `agentId` (Dev by default) in the session's conversation `threadRootId`, over a person's message there. */
export async function sessionRun(
  f: Fixture,
  row: CodeSessionRow,
  threadRootId: string,
  status: (typeof schema.agentRuns.$inferSelect)["status"] = "running",
  extra: Partial<typeof schema.agentRuns.$inferInsert> = {},
) {
  const trigger = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: row.channelId,
    threadId: threadRootId,
    author: { type: "person", userId: f.owner.id },
    body: "change it",
  });
  const [run] = await f.db
    .insert(schema.agentRuns)
    .values({
      orgId: f.org.id,
      agentId: f.agent.id,
      channelId: row.channelId,
      threadRootId,
      triggerMessageId: trigger.id,
      trigger: "mention",
      hop: 1,
      status,
      ...(status === "queued" ? {} : { startedAt: new Date() }),
      ...extra,
    })
    .returning();
  if (!run) throw new Error("no run");
  return run;
}

/**
 * A task waiting in the line of the session's computer, as `start_task` queues one for its worktree (mode `write`, no
 * mission). A shell command: the line reads no executor, and a shell task needs no sign-in to start.
 */
export function queuedTask(
  f: Fixture,
  row: CodeSessionRow,
  options: { threadRootId?: string; channelId?: string; title?: string; mode?: "write" | null } = {},
) {
  return queueMachineTask(
    { db: f.db, pubsub: f.pubsub },
    {
      orgId: f.org.id,
      agent: { id: f.agent.id, handle: "dev" },
      machineId: row.machineId ?? "",
      protocol: MACHINE_PROTOCOL_VERSION,
      machineName: "Mac",
      channelId: options.channelId ?? row.channelId,
      threadRootId: options.threadRootId ?? row.rootMessageId,
      runId: null,
      requestedByUserId: f.owner.id,
      title: options.title ?? "Fix the tests",
      executor: "shell",
      command: "make fix",
      cwd: row.worktreePath,
      mode: options.mode === undefined ? "write" : options.mode,
      missionId: null,
    },
  );
}

/** A queued task taken from the line (`claimQueuedTask` stamps `claimedAt`): it holds what it waited for. */
export async function claimTask(f: Fixture, taskId: string) {
  const [task] = await f.db.select().from(schema.machineTasks).where(eq(schema.machineTasks.id, taskId));
  await f.db
    .update(schema.machineTasks)
    .set({ startRequest: { ...task?.startRequest, claimedAt: new Date().toISOString() } })
    .where(eq(schema.machineTasks.id, taskId));
}

type Answer = (req: MachineRequest, options?: MachineCallOptions) => unknown;

/**
 * A computer for the engine's calls: `status` says it is online at `protocol` (unless `online` is false), and each
 * request is kept and answered by `answer` (what it throws is the computer's refusal); `{}` by default.
 */
export function fakeHub(f: Fixture, options: { protocol?: number; online?: boolean; answer?: Answer } = {}) {
  const calls: { machineId: string; req: MachineRequest; options?: MachineCallOptions }[] = [];
  const state = { online: options.online ?? true, protocol: options.protocol ?? MACHINE_PROTOCOL_VERSION };
  const hub: MachineCaller = {
    status: async (id) =>
      ({
        id,
        orgId: f.org.id,
        name: "Mac",
        online: state.online,
        execAllowed: true,
        os: "linux",
        protocol: state.protocol,
      }) as unknown as MachineStatus,
    call: (async (machineId: string, req: MachineRequest, callOptions?: MachineCallOptions) => {
      calls.push({ machineId, req, ...(callOptions ? { options: callOptions } : {}) });
      if (req.op === "exec") return { exitCode: 0, stdout: "", stderr: "", timedOut: false };
      return (await options.answer?.(req, callOptions)) ?? {};
    }) as MachineCaller["call"],
  };
  return { hub, calls, state, ops: () => calls.map((c) => c.req.op) };
}

/** Waits until `check` holds (background work of the engine), up to about two seconds. */
export async function until(check: () => Promise<boolean> | boolean, what = "the condition") {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}
