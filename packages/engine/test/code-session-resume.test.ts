import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import {
  type CodeSessionRow,
  ConflictError,
  codeSessionGit,
  codeSessionResume,
  createAgent,
  ForbiddenError,
  insertMessage,
  type MachineCaller,
  MachineRequestError,
  RESUME_GIT_MS,
} from "../src";
import { addRunStep } from "../src/runs";
import { addMember, type Fixture, setup } from "./fixtures";

/**
 * Where a code session's agent left off (ADR 0215 §3): what a fresh session of its CLI reads on its first turn in a
 * session it already worked in (the plan, the worktree's git read now or the size last counted, the pull request,
 * its own last lines of work), and the git state the header's button reads, unchanged by it.
 */

setDefaultTimeout(30_000);

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const BRANCH = "agentes/dev/fix-login-1a2b";
const WORKTREE = ".worktrees/c-1a2b3c4d";
const PR_URL = "https://github.com/acme/app/pull/12";

/** Dev's session on `repo`, its worktree ready on a computer of the workspace, the owner in it. */
async function session(options: { repo?: string; worktreeState?: "ready" | "preparing" } = {}) {
  const [machine] = await f.db.insert(schema.machines).values({ orgId: f.org.id, name: "Mac" }).returning();
  const [channel] = await f.db
    .insert(schema.channels)
    .values({
      orgId: f.org.id,
      name: "code-1a2b3c4d",
      kind: "code",
      visibility: "private",
      createdByUserId: f.owner.id,
    })
    .returning();
  const channelId = channel?.id ?? "";
  const id = crypto.randomUUID();
  const repo = options.repo ?? "acme/app";
  const root = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId,
    author: { type: "person", userId: f.owner.id },
    body: "Code session: Fix the login",
    meta: { codeSession: { sessionId: id, repo, title: "Fix the login" } },
  });
  await f.db.insert(schema.channelMembers).values([
    { orgId: f.org.id, channelId, userId: f.owner.id },
    { orgId: f.org.id, channelId, agentId: f.agent.id, autoReply: true },
  ]);
  const [row] = await f.db
    .insert(schema.codeSessions)
    .values({
      id,
      orgId: f.org.id,
      channelId,
      rootMessageId: root.id,
      agentId: f.agent.id,
      machineId: machine?.id ?? null,
      repo,
      repoDir: `repos/${repo}`,
      title: "Fix the login",
      branch: BRANCH,
      baseBranch: "main",
      worktreePath: WORKTREE,
      worktreeState: options.worktreeState ?? "ready",
      createdBy: f.owner.id,
    })
    .returning();
  if (!row) throw new Error("no session");
  return row;
}

const set = async (row: CodeSessionRow, patch: Partial<CodeSessionRow>) => {
  const [next] = await f.db
    .update(schema.codeSessions)
    .set(patch)
    .where(eq(schema.codeSessions.id, row.id))
    .returning();
  return next ?? row;
};

/** A run of `agentId` (Dev by default) in `channelId`, done, created at `at` (now by default). */
async function run(channelId: string, options: { agentId?: string; at?: Date } = {}) {
  const [row] = await f.db
    .insert(schema.agentRuns)
    .values({
      orgId: f.org.id,
      agentId: options.agentId ?? f.agent.id,
      channelId,
      threadRootId: crypto.randomUUID(),
      triggerMessageId: crypto.randomUUID(),
      trigger: "mention",
      hop: 1,
      status: "done",
      ...(options.at ? { createdAt: options.at } : {}),
    })
    .returning();
  if (!row) throw new Error("no run");
  return row;
}

/** Another agent of the workspace. */
const otherAgent = async () =>
  (
    await createAgent(
      f.db,
      f.owner.id,
      f.org.id,
      { name: "Rex", handle: "rex", role: "Reviewer", instructions: "", credentialId: f.credential.id },
      { model: "claude-sonnet-5-5" },
    )
  ).id;

/** A call of the CLI's own on a run's trail (`cliTool`, ADR 0215 §7). */
const step = (r: { id: string; orgId: string }, cliTool: Record<string, unknown>) =>
  addRunStep(f.db, r, "context", { cliTool: { id: crypto.randomUUID(), ok: true, ...cliTool } });

const PLAN = {
  items: [
    { title: "Read the login form", status: "done" as const },
    { title: "Fix the redirect", status: "doing" as const },
    { title: "Add a test", status: "todo" as const },
  ],
  at: new Date().toISOString(),
};

type ExecRequest = { op: string; command: string; cwd: string; timeoutSeconds: number; agent: { id: string } };
type ExecOut = { exitCode: number; stdout: string; stderr?: string; timedOut?: boolean };

/**
 * The session's computer, answering git by the command's words (`answer` returns undefined: git fails there, as a
 * missing ref does). Each call is kept with the time it was given.
 */
function computer(answer: (command: string) => ExecOut | undefined | Promise<ExecOut>) {
  const calls: { machineId: string; request: ExecRequest; timeoutMs?: number }[] = [];
  const hub = {
    call: async (machineId: string, request: ExecRequest, options?: { timeoutMs?: number }) => {
      calls.push({ machineId, request, timeoutMs: options?.timeoutMs });
      const out = (await answer(request.command)) ?? { exitCode: 1, stdout: "" };
      return { stderr: "", ...out };
    },
    status: async () => null,
  };
  return { hub: hub as unknown as MachineCaller, calls };
}

/** Git answering as a worktree with `status` (porcelain v1 with its branch line), and these refs and counts. */
const git =
  (status: string, more: Record<string, string> = {}) =>
  (command: string): ExecOut | undefined => {
    if (command.startsWith("git --no-pager status --porcelain=v1 --branch")) return { exitCode: 0, stdout: status };
    const key = Object.keys(more).find((k) => command.includes(k));
    return key === undefined ? undefined : { exitCode: 0, stdout: more[key] ?? "" };
  };

const resume = (row: CodeSessionRow, runId: string, hub: MachineCaller | null = null, agentId = f.agent.id) =>
  codeSessionResume({ db: f.db, hub }, { orgId: f.org.id, channelId: row.channelId, agentId, runId });

describe("where you left off in this session (ADR 0215 §3)", () => {
  test("the plan, git read now, the pull request and its own last steps, oldest first", async () => {
    f = await setup();
    let row = await session();
    row = await set(row, { plan: PLAN, prNumber: 12, prUrl: PR_URL });
    const earlier = await run(row.channelId, { at: new Date(Date.now() - 60_000) });
    await step(earlier, { name: "Read", verb: "read", target: "src/login.ts" });
    await step(earlier, { name: "Edit", verb: "edit", target: "src/login.ts", meta: { added: 3, removed: 1 } });
    await step(earlier, { name: "TodoWrite", verb: "other" });
    await step(earlier, { name: "Bash", verb: "run", target: "bun test login", meta: { passed: 4 } });
    // Another agent's work there, and its own in another conversation, aren't its steps here.
    const other = await run(row.channelId, { agentId: await otherAgent(), at: new Date(Date.now() - 50_000) });
    await step(other, { name: "Bash", verb: "run", target: "rm -rf build" });
    await step(await run(f.general.id), { name: "Bash", verb: "run", target: "ls elsewhere" });
    const now = await run(row.channelId);
    // This run's own steps come after where it left off.
    await step(now, { name: "Bash", verb: "run", target: "git status" });
    const { hub, calls } = computer(
      git(`## ${BRANCH}...origin/${BRANCH} [ahead 1]\n M src/login.ts\n?? src/login.test.ts\n`),
    );
    expect(await resume(row, now.id, hub)).toBe(
      [
        "# Where you left off in this session",
        "You start a new session of your own here: your earlier turns in this conversation aren't in it. Where the work stands:",
        '- Plan: 1 of 3 done; doing "Fix the redirect"; next "Add a test".',
        `- Git, read just now on branch \`${BRANCH}\`: 2 files changed and not committed; 1 commit not pushed. Next: commit (push and open a pull request only when the person asks).`,
        `- Pull request #12 is open: ${PR_URL}`,
        "- Your last steps in this session, oldest first: edited src/login.ts (+3 −1); ran `bun test login` (4 passed).",
        "Go on from there; look at the worktree yourself before you change anything.",
      ].join("\n"),
    );
    // Read in the worktree as its agent, each read cut short to fit the wait.
    expect(calls[0]).toMatchObject({
      machineId: row.machineId,
      timeoutMs: 4_000,
      request: { op: "exec", cwd: WORKTREE, timeoutSeconds: 3, agent: { id: f.agent.id } },
    });
  });

  test("a pull request told merged where the session came from reads merged", async () => {
    f = await setup();
    let row = await session();
    row = await set(row, { prNumber: 12, prUrl: PR_URL });
    await f.db
      .update(schema.messages)
      .set({
        meta: { codeSession: { sessionId: row.id, repo: "acme/app", title: "Fix the login", told: { pr_merged: 12 } } },
      })
      .where(eq(schema.messages.id, row.rootMessageId));
    await run(row.channelId, { at: new Date(Date.now() - 60_000) });
    const text = await resume(row, (await run(row.channelId)).id);
    expect(text).toContain(`- Pull request #12 was merged: ${PR_URL}`);
    // Another pull request merged earlier is no word on this one.
    row = await set(row, { prNumber: 13, prUrl: null });
    expect(await resume(row, crypto.randomUUID())).toContain("- Pull request #13 is open.");
  });

  test("git's words for each state, a local project's included", async () => {
    f = await setup();
    const row = await session();
    await run(row.channelId, { at: new Date(Date.now() - 60_000) });
    const runId = (await run(row.channelId)).id;
    const read = async (answer: Parameters<typeof computer>[0], on = row) =>
      ((await resume(on, runId, computer(answer).hub)) ?? "").split("\n").find((l) => l.startsWith("- Git")) ?? null;

    expect(await read(git(`## ${BRANCH}...origin/${BRANCH}\n`))).toBe(
      `- Git, read just now on branch \`${BRANCH}\`: everything is committed and pushed. Next: open a pull request, when the person asks.`,
    );
    // Pushed without tracking: the remote branch's copy says what is still ahead.
    expect(
      await read(git(`## ${BRANCH}\n`, { "rev-parse --verify": "f00d\n", [`origin/${BRANCH}'..HEAD`]: "2\n" })),
    ).toBe(`- Git, read just now on branch \`${BRANCH}\`: 2 commits not pushed. Next: push, when the person asks.`);
    // Nothing done since the worktree started: nothing to say about git.
    expect(await read(git(`## ${BRANCH}\n`))).toBeNull();
    // With a pull request open, its own line says it: no next step for git.
    const withPr = await set(row, { prNumber: 12, prUrl: PR_URL });
    expect(await read(git(`## ${BRANCH}...origin/${BRANCH}\n`), withPr)).toBe(
      `- Git, read just now on branch \`${BRANCH}\`: everything is committed and pushed.`,
    );

    // A local project: merged into its base branch on the computer, never pushed, and no pull request.
    const local = await set(row, { repo: "hello-world", prNumber: 7, prUrl: null });
    const text = await resume(local, runId, computer(git(`## ${BRANCH}\n`, { "'main'..HEAD": "3\n" })).hub);
    expect(text).toContain(
      `- Git, read just now on branch \`${BRANCH}\`: 3 commits not merged into \`main\`. Next: merge into \`main\` on the computer when the person asks.`,
    );
    expect(text).not.toContain("Pull request");
    expect(await read(git(`## ${BRANCH}\n M a.ts\n`, { "'main'..HEAD": "1\n" }), local)).toBe(
      `- Git, read just now on branch \`${BRANCH}\`: 1 file changed and not committed; 1 commit not merged into \`main\`. Next: commit.`,
    );
  });

  test("the size last counted stands in when git can't be read in time", async () => {
    f = await setup();
    let row = await session();
    row = await set(row, { files: 2, added: 3, removed: 1, statAt: new Date() });
    await run(row.channelId, { at: new Date(Date.now() - 60_000) });
    const runId = (await run(row.channelId)).id;
    const gitLine = (text: string | null) => (text ?? "").split("\n").find((l) => l.startsWith("- Git"));

    // Its computer never answers: cut at RESUME_GIT_MS.
    expect(RESUME_GIT_MS).toBe(5_000);
    const silent = computer(() => new Promise<ExecOut>(() => {}));
    const started = Date.now();
    const late = await resume(row, runId, silent.hub);
    const took = Date.now() - started;
    expect(took).toBeGreaterThanOrEqual(RESUME_GIT_MS - 50);
    expect(took).toBeLessThan(RESUME_GIT_MS + 2_000);
    expect(gitLine(late)).toBe("- Git: your computer didn't answer in time. Last counted: +3 −1 in 2 files.");
    // It fails: the same, at once.
    const failing = computer(() => Promise.reject(new MachineRequestError("timeout", "no answer")));
    expect(gitLine(await resume(row, runId, failing.hub))).toBe(
      "- Git: your computer didn't answer in time. Last counted: +3 −1 in 2 files.",
    );
    // Not asked (no hub, or no worktree to read): the size last counted, as is.
    expect(gitLine(await resume(row, runId))).toBe("- Git, last counted: +3 −1 in 2 files.");
    const preparing = await set(row, { worktreeState: "preparing", files: 1 });
    const unused = computer(git(""));
    expect(gitLine(await resume(preparing, runId, unused.hub))).toBe("- Git, last counted: +3 −1 in 1 file.");
    expect(unused.calls).toEqual([]);
  });

  test("nothing for a session closed or not its own, on its first run there, or with nothing to say", async () => {
    f = await setup();
    let row = await session();
    row = await set(row, { plan: PLAN });
    const first = await run(row.channelId);
    // Its first run there: nothing to pick up. Runs elsewhere, another agent's, or started after it don't count.
    expect(await resume(row, first.id)).toBeNull();
    await run(f.general.id, { at: new Date(Date.now() - 60_000) });
    await run(row.channelId, { agentId: await otherAgent(), at: new Date(Date.now() - 60_000) });
    await run(row.channelId, { at: new Date(Date.now() + 60_000) });
    expect(await resume(row, first.id)).toBeNull();

    const later = await run(row.channelId, { at: new Date(Date.now() + 120_000) });
    expect(await resume(row, later.id)).toContain("- Plan: 1 of 3 done");
    // Not a session's conversation, another agent, a closed session.
    expect(
      await codeSessionResume(
        { db: f.db },
        { orgId: f.org.id, channelId: f.general.id, agentId: f.agent.id, runId: later.id },
      ),
    ).toBeNull();
    expect(await resume(row, later.id, null, crypto.randomUUID())).toBeNull();
    const closed = await set(row, { archivedAt: new Date() });
    expect(await resume(closed, later.id)).toBeNull();
    // Open again with no plan, no size, no pull request and no steps: nothing to say.
    const bare = await set(row, { archivedAt: null, plan: null });
    expect(await resume(bare, later.id)).toBeNull();
  });
});

describe("the header's git state (codeSessionGit), unchanged", () => {
  test("read with the panel's wait, the next step it offers", async () => {
    f = await setup();
    const row = await session();
    const deps = (hub: MachineCaller | null) => ({ db: f.db, hub });
    const dirty = computer(git(`## ${BRANCH}...origin/${BRANCH} [ahead 1]\n M src/login.ts\n?? new.ts\n`));
    expect(await codeSessionGit(deps(dirty.hub), f.owner.id, f.org.id, row.id)).toEqual({
      uncommitted: 2,
      ahead: 1,
      upstream: true,
      local: false,
      pr: null,
      next: "commit",
    });
    expect(dirty.calls).toHaveLength(1);
    expect(dirty.calls[0]).toMatchObject({
      timeoutMs: 25_000,
      request: {
        op: "exec",
        command: "git --no-pager status --porcelain=v1 --branch",
        cwd: WORKTREE,
        timeoutSeconds: 20,
        agent: { id: f.agent.id },
      },
    });
    await set(row, { prNumber: 12, prUrl: PR_URL });
    const clean = computer(git(`## ${BRANCH}...origin/${BRANCH}\n`));
    expect(await codeSessionGit(deps(clean.hub), f.owner.id, f.org.id, row.id)).toEqual({
      uncommitted: 0,
      ahead: 0,
      upstream: true,
      local: false,
      pr: { number: 12, url: PR_URL },
      next: "merge",
    });
    // Never pushed: a branch made from its base commit counts what is on top of it.
    await set(row, { prNumber: null, prUrl: null, baseSha: "abc1234" });
    const fresh = computer(git(`## ${BRANCH}\n`, { "'abc1234'..HEAD": "2\n" }));
    expect(await codeSessionGit(deps(fresh.hub), f.owner.id, f.org.id, row.id)).toMatchObject({
      ahead: 2,
      upstream: false,
      next: "push",
    });
    // A local project: merged into its base branch, never pushed.
    await set(row, { repo: "hello-world", baseSha: null });
    const local = computer(git(`## ${BRANCH}\n`, { "'main'..HEAD": "3\n" }));
    expect(await codeSessionGit(deps(local.hub), f.owner.id, f.org.id, row.id)).toEqual({
      uncommitted: 0,
      ahead: 3,
      upstream: false,
      local: true,
      pr: null,
      next: "merge",
    });
  });

  test("its refusals: no computer, a worktree not ready, git failing or slow, someone outside the session", async () => {
    f = await setup();
    const row = await session();
    const deps = (hub: MachineCaller | null) => ({ db: f.db, hub });
    await expect(codeSessionGit(deps(null), f.owner.id, f.org.id, row.id)).rejects.toMatchObject({
      code: "code_session.offline",
    });
    const failing = computer(() => ({ exitCode: 128, stdout: "", stderr: "fatal: not a git repository" }));
    const failed = codeSessionGit(deps(failing.hub), f.owner.id, f.org.id, row.id);
    await expect(failed).rejects.toBeInstanceOf(ConflictError);
    await expect(failed).rejects.toMatchObject({
      code: "code_session.git_failed",
      message: "fatal: not a git repository",
    });
    const slow = computer(() => ({ exitCode: 0, stdout: "", timedOut: true }));
    await expect(codeSessionGit(deps(slow.hub), f.owner.id, f.org.id, row.id)).rejects.toMatchObject({
      message: "the computer did not answer within 20 s",
    });
    const member = await addMember(f.db, f.org.id, "member");
    await expect(codeSessionGit(deps(slow.hub), member.id, f.org.id, row.id)).rejects.toBeInstanceOf(ForbiddenError);
    await set(row, { worktreeState: "preparing" });
    await expect(codeSessionGit(deps(slow.hub), f.owner.id, f.org.id, row.id)).rejects.toMatchObject({
      code: "code_session.not_ready",
    });
  });
});
