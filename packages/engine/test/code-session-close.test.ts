import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { type MachineRequest, userTopic } from "@agenteschat/adapters";
import { eq, schema } from "@agenteschat/db";
import {
  announceCodeSession,
  announceCodeSessionById,
  archiveCodeSession,
  baseFromOf,
  closeCodeSessionWork,
  closeCodeWorktree,
  codeSavedRef,
  codeSessionBrief,
  ensureCodeSessionsOn,
  getCodeSession,
  listCodeSessions,
  MachineRequestError,
  prepareCodeSession,
  SYSTEM_STOP_REASONS,
  stopRun,
  WORKTREE_CLOSE_TIMEOUT_MS,
} from "../src";
import {
  agentOn,
  BASE_SHA,
  BRANCH,
  codeSession,
  fakeHub,
  pairedComputer,
  queuedTask,
  sessionNow,
  sessionRun,
  until,
  WORKTREE,
} from "./code-session-helpers";
import { addMember, type Fixture, setup } from "./fixtures";

/**
 * A code session's start and close (ADR 0215 §3, §17): its worktree starts from the remote's default-branch tip where
 * the computer can make it there, and closing ends its work and keeps what wasn't committed before the worktree goes.
 */

setDefaultTimeout(30_000);

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const SAVED = "fedcba9876543210fedcba9876543210fedcba98";
const DAY = 24 * 3600_000;

type Worktree = Extract<MachineRequest, { op: "mission.worktree" }>;
const worktreeCalls = (calls: { req: MachineRequest }[]) =>
  calls.map((c) => c.req).filter((r): r is Worktree => r.op === "mission.worktree");

/** The runner's `ensure` answer for a worktree made now, saying where it started when asked. */
const ensured = (req: Worktree, startedFrom?: "remote" | "checkout") => ({
  path: req.path,
  branch: req.branch,
  baseBranch: "main",
  baseSha: BASE_SHA,
  created: true,
  dirty: false,
  setupCommand: null,
  copied: [],
  ...(startedFrom ? { startedFrom } : {}),
});

describe("the worktree starts from the remote's tip", () => {
  test("what it started from, by how the checkout's sync went and where the runner made the branch", () => {
    for (const sync of ["cloned", "updated"] as const)
      expect(baseFromOf(sync, { startedFrom: "remote" })).toBe("remote");
    // The remote couldn't be fetched just now: the tip as an earlier fetch left it.
    for (const sync of [null, "missing", "failed", "cloning"] as const)
      expect(baseFromOf(sync, { startedFrom: "remote" })).toBe("remote_cached");
    for (const sync of [null, "cloned", "updated", "failed"] as const)
      expect(baseFromOf(sync, { startedFrom: "checkout" })).toBe("checkout");
    // An older computer was never asked, and a local project neither.
    expect(baseFromOf("cloned", {})).toBeNull();
    expect(baseFromOf("updated", null)).toBeNull();
    expect(baseFromOf(null, null)).toBeNull();
  });

  test("asked only of a hosted session with no start yet, on a computer at protocol 107", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    const preparing = { worktreeState: "preparing" as const, patch: { baseSha: null, baseBranch: null } };
    const hosted = await codeSession(f, { machineId: mac, ...preparing });
    const started = await codeSession(f, { machineId: mac, worktreeState: "preparing" });
    const local = await codeSession(f, { machineId: mac, ...preparing, repo: "hello-world" });
    const { hub, calls, state } = fakeHub(f, {
      answer: (req) =>
        req.op === "mission.worktree" ? ensured(req, "startFrom" in req && req.startFrom ? "remote" : undefined) : {},
    });
    const deps = { db: f.db, pubsub: f.pubsub, hub };

    await prepareCodeSession(deps, hosted.id);
    const [asked] = worktreeCalls(calls);
    expect(asked).toMatchObject({ action: "ensure", startFrom: "remote" });
    expect(asked && "baseSha" in asked).toBe(false);
    // No sync ran here (no git proxy in this test): the tip is the one an earlier fetch left.
    expect(await sessionNow(f, hosted.id)).toMatchObject({ worktreeState: "ready", baseFrom: "remote_cached" });

    calls.length = 0;
    await prepareCodeSession(deps, started.id);
    const [again] = worktreeCalls(calls);
    expect(again).toMatchObject({ action: "ensure", baseSha: BASE_SHA });
    expect(again && "startFrom" in again).toBe(false);
    expect((await sessionNow(f, started.id)).baseFrom).toBeNull();

    calls.length = 0;
    await prepareCodeSession(deps, local.id);
    const [project] = worktreeCalls(calls);
    expect(project && "startFrom" in project).toBe(false);
    expect((await sessionNow(f, local.id)).baseFrom).toBeNull();

    // A computer older than 107 makes the branch from its checkout, and says nothing about it.
    state.protocol = 106;
    const older = await codeSession(f, { machineId: mac, ...preparing });
    calls.length = 0;
    await prepareCodeSession(deps, older.id);
    const [old] = worktreeCalls(calls);
    expect(old?.action).toBe("ensure");
    expect(old && "startFrom" in old).toBe(false);
    expect(await sessionNow(f, older.id)).toMatchObject({ worktreeState: "ready", baseFrom: null });
  });

  test("a runner that couldn't use the remote's tip made it from the checkout", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    const row = await codeSession(f, {
      machineId: mac,
      worktreeState: "preparing",
      patch: { baseSha: null, baseBranch: null },
    });
    const { hub } = fakeHub(f, {
      answer: (req) => (req.op === "mission.worktree" ? ensured(req, "checkout") : {}),
    });
    await prepareCodeSession({ db: f.db, pubsub: f.pubsub, hub }, row.id);
    expect((await sessionNow(f, row.id)).baseFrom).toBe("checkout");
  });

  test("the views carry it, and the agent's brief says where its branch started", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    await agentOn(f, mac);
    const row = await codeSession(f, { machineId: mac, patch: { baseFrom: "remote" } });
    expect((await getCodeSession(f.db, f.owner.id, f.org.id, row.id)).baseFrom).toBe("remote");
    expect((await listCodeSessions(f.db, f.owner.id, f.org.id)).map((v) => v.baseFrom)).toEqual(["remote"]);

    const brief = async (baseFrom: "remote" | "remote_cached" | "checkout" | null) => {
      await f.db.update(schema.codeSessions).set({ baseFrom }).where(eq(schema.codeSessions.id, row.id));
      return (await codeSessionBrief(f.db, f.org.id, row.channelId, f.agent.id)) ?? "";
    };
    expect(await brief("remote")).toContain(
      `You work in its own git worktree, on branch \`${BRANCH}\`, made from the newest \`main\` on the remote, fetched as the session began (0123456): only your commits are on top of it.`,
    );
    const cached = await brief("remote_cached");
    expect(cached).toContain("made from `main` as last fetched from the remote (0123456)");
    expect(cached).toContain("`git log HEAD..origin/main`");
    expect(await brief("checkout")).toContain(
      "made from the checkout's own branch `main` (0123456), since the newest code on the remote couldn't be used on this computer",
    );
    // Not known (an older computer, a local project): today's words.
    expect(await brief(null)).toContain(`on branch \`${BRANCH}\`, made from \`main\` at 0123456.`);
  });
});

describe("closing keeps what wasn't committed", () => {
  test("it closes at once; then its runs stop, its tasks and requests end, its terminals end, and the worktree goes with its work kept", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    await agentOn(f, mac);
    const row = await codeSession(f, { machineId: mac });
    const other = await codeSession(f, { machineId: mac, title: "Another" });
    const running = await sessionRun(f, row, row.rootMessageId, "running");
    const queued = await sessionRun(f, row, row.rootMessageId, "queued");
    const elsewhere = await sessionRun(f, other, other.rootMessageId, "running");
    const task = await queuedTask(f, row);
    const otherTask = await queuedTask(f, other);
    const [request] = await f.db
      .insert(schema.deviceAccessRequests)
      .values({
        orgId: f.org.id,
        machineId: mac,
        requesterUserId: f.owner.id,
        agentId: f.agent.id,
        codeSessionId: row.id,
        expiresAt: new Date(Date.now() + DAY),
      })
      .returning();
    let release = () => {};
    const removing = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { hub, calls } = fakeHub(f, {
      answer: async (req) => {
        if (req.op === "terminal.list")
          return {
            terminals: [{ id: "AAAAAAAAAAA1", label: "1", keep: null, openedAt: 1, watched: false }],
            max: 3,
            computer: { open: 1, max: 10 },
          };
        if (req.op === "terminal.end") return { ended: true };
        if (req.op === "mission.worktree") {
          await removing;
          return { removed: true, saved: { sha: SAVED, files: 2 } };
        }
        return {};
      },
    });

    await archiveCodeSession({ db: f.db, pubsub: f.pubsub, hub }, f.owner.id, f.org.id, row.id);
    // Closed before its worktree is touched: out of everyone's list, its conversation archived.
    const closed = await sessionNow(f, row.id);
    expect(closed.archivedAt).not.toBeNull();
    expect(closed.worktreeState).toBe("ready");
    const [channel] = await f.db.select().from(schema.channels).where(eq(schema.channels.id, row.channelId));
    expect(channel?.archivedAt).not.toBeNull();
    expect(await listCodeSessions(f.db, f.owner.id, f.org.id)).toHaveLength(1);

    // Its work ends before the worktree is asked to go.
    await until(() => worktreeCalls(calls).length > 0, "the worktree's removal");
    const runs = await f.db.select().from(schema.agentRuns).where(eq(schema.agentRuns.channelId, row.channelId));
    for (const id of [running.id, queued.id])
      expect(runs.find((r) => r.id === id)).toMatchObject({ status: "canceled", error: "code_session_closed" });
    const tasks = await f.db.select().from(schema.machineTasks);
    expect(tasks.find((t) => t.id === task.id)?.status).toBe("canceled");
    expect(tasks.find((t) => t.id === otherTask.id)?.status).toBe("queued");
    const [elsewhereNow] = await f.db.select().from(schema.agentRuns).where(eq(schema.agentRuns.id, elsewhere.id));
    expect(elsewhereNow?.status).toBe("running");
    const [requestNow] = await f.db
      .select()
      .from(schema.deviceAccessRequests)
      .where(eq(schema.deviceAccessRequests.id, request?.id ?? ""));
    expect(requestNow?.status).toBe("expired");
    // Its terminals, listed by its group, end.
    const listed = calls.find((c) => c.req.op === "terminal.list")?.req;
    expect(listed).toMatchObject({ op: "terminal.list", group: row.id });
    expect(calls.find((c) => c.req.op === "terminal.end")?.req).toMatchObject({
      group: row.id,
      terminalId: "AAAAAAAAAAA1",
    });
    expect((await sessionNow(f, row.id)).worktreeState).toBe("ready");

    release();
    await until(async () => (await sessionNow(f, row.id)).worktreeState === "removed", "the removed state");
    expect(await sessionNow(f, row.id)).toMatchObject({ savedSha: SAVED, worktreeError: null });
    const removal = calls.find((c) => c.req.op === "mission.worktree");
    expect(removal?.req).toMatchObject({
      action: "remove",
      repo: row.repoDir,
      path: WORKTREE,
      branch: BRANCH,
      deleteBranch: false,
      save: { ref: `refs/agentes/sessions/${row.id}/saved` },
    });
    expect((removal?.req as { save?: { message: string } } | undefined)?.save?.message).toContain(
      `Its branch: ${BRANCH}.`,
    );
    expect(removal?.options?.timeoutMs).toBe(WORKTREE_CLOSE_TIMEOUT_MS);
    expect(WORKTREE_CLOSE_TIMEOUT_MS).toBe(600_000);
    expect(codeSavedRef(row.id)).toBe(`refs/agentes/sessions/${row.id}/saved`);
  });

  test("only who opened it, or an administrator, closes it", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    const row = await codeSession(f, { machineId: mac });
    const member = await addMember(f.db, f.org.id, "member", "Rafa");
    await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: row.channelId, userId: member.id });
    const { hub } = fakeHub(f);
    await expect(
      archiveCodeSession({ db: f.db, pubsub: f.pubsub, hub }, member.id, f.org.id, row.id),
    ).rejects.toMatchObject({ code: "code_session.not_yours" });
    expect((await sessionNow(f, row.id)).archivedAt).toBeNull();
  });

  test("what couldn't be kept stays on the computer: the worktree too, with why, and the session still ready", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    const row = await codeSession(f, { machineId: mac, patch: { archivedAt: new Date() } });
    const { hub } = fakeHub(f, {
      answer: (req) => {
        if (req.op === "mission.worktree") throw new MachineRequestError("save_failed", "git commit: disk full");
        return {};
      },
    });
    await closeCodeWorktree({ db: f.db, pubsub: f.pubsub, hub }, row);
    expect(await sessionNow(f, row.id)).toMatchObject({
      worktreeState: "ready",
      savedSha: null,
      worktreeError:
        "Closing couldn't keep the work that wasn't committed, so the worktree stayed on the computer: git commit: disk full",
    });
  });

  test("offline or no answer in time: nothing changes, and its computer's next hello tries again within 30 days", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    const row = await codeSession(f, { machineId: mac, patch: { archivedAt: new Date(Date.now() - DAY) } });
    const old = await codeSession(f, {
      machineId: mac,
      title: "Old",
      patch: { archivedAt: new Date(Date.now() - 31 * DAY) },
    });
    const open = await codeSession(f, { machineId: mac, title: "Open" });
    let late = true;
    const { hub, calls, state } = fakeHub(f, {
      online: false,
      answer: (req) => {
        if (req.op !== "mission.worktree") return {};
        if (late) throw new MachineRequestError("timeout", "the computer did not answer");
        return { removed: true, saved: null };
      },
    });
    const deps = { db: f.db, pubsub: f.pubsub, hub };
    await closeCodeWorktree(deps, row);
    expect(calls).toEqual([]);
    expect(await sessionNow(f, row.id)).toMatchObject({ worktreeState: "ready", worktreeError: null });

    state.online = true;
    await closeCodeWorktree(deps, row);
    expect(await sessionNow(f, row.id)).toMatchObject({ worktreeState: "ready", worktreeError: null });

    late = false;
    calls.length = 0;
    await ensureCodeSessionsOn(deps, mac);
    await until(async () => (await sessionNow(f, row.id)).worktreeState === "removed", "the retried removal");
    // Nothing was left to keep: no saved commit.
    expect((await sessionNow(f, row.id)).savedSha).toBeNull();
    // One closed over 30 days ago, and one still open, are left as they are.
    expect(worktreeCalls(calls).map((c) => c.path)).toEqual([WORKTREE]);
    expect((await sessionNow(f, old.id)).worktreeState).toBe("ready");
    expect((await sessionNow(f, open.id)).worktreeState).toBe("ready");
  });

  test("a computer older than 107 removes the worktree as before, with no save", async () => {
    f = await setup();
    const mac = await pairedComputer(f, "Mac", 106);
    const row = await codeSession(f, { machineId: mac, patch: { archivedAt: new Date() } });
    const { hub, calls } = fakeHub(f, { protocol: 106, answer: () => ({ removed: true }) });
    await closeCodeSessionWork({ db: f.db, pubsub: f.pubsub, hub }, row.id, f.owner.id);
    const [removal] = worktreeCalls(calls);
    expect(removal).toMatchObject({ action: "remove", path: WORKTREE, deleteBranch: false });
    expect(removal && "save" in removal).toBe(false);
    // Nor are its terminals listed by session there.
    expect(calls.some((c) => c.req.op === "terminal.list")).toBe(false);
    expect(await sessionNow(f, row.id)).toMatchObject({ worktreeState: "removed", savedSha: null });
  });

  test("an open session isn't closed by its work's end", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    const row = await codeSession(f, { machineId: mac });
    const { hub, calls } = fakeHub(f);
    await closeCodeSessionWork({ db: f.db, pubsub: f.pubsub, hub }, row.id, f.owner.id);
    expect(calls).toEqual([]);
    expect((await sessionNow(f, row.id)).worktreeState).toBe("ready");
  });

  test("the session's page says whether closing keeps it: its computer is new enough", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    const row = await codeSession(f, { machineId: mac });
    expect((await getCodeSession(f.db, f.owner.id, f.org.id, row.id)).savesOnClose).toBe(true);
    await f.db.update(schema.machines).set({ protocol: 106 }).where(eq(schema.machines.id, mac));
    expect((await getCodeSession(f.db, f.owner.id, f.org.id, row.id)).savesOnClose).toBe(false);
    await f.db.update(schema.codeSessions).set({ machineId: null }).where(eq(schema.codeSessions.id, row.id));
    expect((await getCodeSession(f.db, f.owner.id, f.org.id, row.id)).savesOnClose).toBe(false);
    // Only on the session's own page.
    expect((await listCodeSessions(f.db, f.owner.id, f.org.id))[0]).not.toHaveProperty("savesOnClose");
  });

  test("a new session's brief points at what closed sessions of the repository kept, for 30 days", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    await agentOn(f, mac);
    const POINTER = "Work that closed sessions of this repository hadn't committed is kept on this computer";
    const row = await codeSession(f, { machineId: mac });
    const brief = async () => (await codeSessionBrief(f.db, f.org.id, row.channelId, f.agent.id)) ?? "";
    expect(await brief()).not.toContain(POINTER);
    // Closed over 30 days ago, or on another repository: not pointed to.
    await codeSession(f, {
      machineId: mac,
      title: "Old",
      patch: { archivedAt: new Date(Date.now() - 31 * DAY), savedSha: SAVED, worktreeState: "removed" },
    });
    await codeSession(f, {
      machineId: mac,
      title: "Elsewhere",
      repo: "acme/site",
      patch: { archivedAt: new Date(), savedSha: SAVED, worktreeState: "removed" },
    });
    expect(await brief()).not.toContain(POINTER);
    await codeSession(f, {
      machineId: mac,
      title: "Kept",
      repo: "Acme/App",
      patch: { archivedAt: new Date(Date.now() - DAY), savedSha: SAVED, worktreeState: "removed" },
    });
    const text = await brief();
    expect(text).toContain(POINTER);
    expect(text).toContain("git for-each-ref --sort=-creatordate refs/agentes/sessions");
  });

  test("a run stopped because its session closed hands nothing on", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    const row = await codeSession(f, { machineId: mac });
    const waiting = await sessionRun(f, row, row.rootMessageId, "queued");
    const unread = await sessionRun(f, row, row.rootMessageId, "done");
    await f.db
      .update(schema.agentRuns)
      .set({ pendingMessageIds: [unread.triggerMessageId], afterMessageIds: [unread.triggerMessageId] })
      .where(eq(schema.agentRuns.id, waiting.id));
    const before = await f.db.select().from(schema.agentRuns).where(eq(schema.agentRuns.channelId, row.channelId));
    await stopRun({ db: f.db, pubsub: f.pubsub }, f.org.id, waiting, "code", {
      type: "system",
      reason: "code_session_closed",
    });
    const after = await f.db.select().from(schema.agentRuns).where(eq(schema.agentRuns.channelId, row.channelId));
    expect(after).toHaveLength(before.length);
    expect(after.find((r) => r.id === waiting.id)).toMatchObject({
      status: "canceled",
      error: "code_session_closed",
      pendingMessageIds: [],
      afterMessageIds: [],
    });
  });

  test("a closed session's stop is a system reason of its own, in the operator's contract too", async () => {
    const at = SYSTEM_STOP_REASONS.indexOf("code_session_closed");
    expect(at).toBe(SYSTEM_STOP_REASONS.indexOf("mission_executor_changed") + 1);
    const contract = await Bun.file(`${import.meta.dir}/../../../apps/server/test/operator-openapi.json`).text();
    const next = [...contract.matchAll(/"mission_executor_changed",\s*"([a-z_]+)"/g)].map((m) => m[1]);
    expect(next).toEqual(["code_session_closed", "code_session_closed", "code_session_closed"]);
  });
});

describe("telling a session's people", () => {
  test("every person in its conversation hears it changed, and nobody else", async () => {
    f = await setup();
    const mac = await pairedComputer(f);
    const row = await codeSession(f, { machineId: mac });
    const member = await addMember(f.db, f.org.id, "member", "Rafa");
    const outsider = await addMember(f.db, f.org.id, "member", "Bia");
    await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: row.channelId, userId: member.id });
    const heard = new Map<string, unknown[]>();
    for (const id of [f.owner.id, member.id, outsider.id]) {
      const events: unknown[] = [];
      heard.set(id, events);
      f.pubsub.subscribe(userTopic(f.org.id, id), (e) => events.push(e));
    }
    await announceCodeSession({ db: f.db, pubsub: f.pubsub }, row);
    const updated = { type: "code_session.updated", sessionId: row.id };
    expect(heard.get(f.owner.id)).toEqual([updated]);
    expect(heard.get(member.id)).toEqual([updated]);
    expect(heard.get(outsider.id)).toEqual([]);

    await announceCodeSessionById({ db: f.db, pubsub: f.pubsub }, f.org.id, row.id);
    expect(heard.get(f.owner.id)).toHaveLength(2);
    // A session that's gone, or another workspace's id: nothing.
    await announceCodeSessionById({ db: f.db, pubsub: f.pubsub }, f.org.id, crypto.randomUUID());
    await announceCodeSessionById({ db: f.db, pubsub: f.pubsub }, crypto.randomUUID(), row.id);
    expect(heard.get(f.owner.id)).toHaveLength(2);
    // With no pub/sub, nothing to tell.
    await announceCodeSession({ db: f.db }, row);
    expect(heard.get(f.owner.id)).toHaveLength(2);
  });
});
