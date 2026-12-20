import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { and, eq, rowsOf, schema, sql } from "@agenteschat/db";
import {
  archiveCodeSession,
  type CodeSessionFrom,
  type CodeSessionRow,
  codeSessionBrief,
  codeSessionLink,
  codeSessionOnBranch,
  codeSessionPrMerged,
  createCodeSession,
  GITHUB_EVENT_JOB,
  insertMessage,
  insertOriginRange,
  NotFoundError,
  ORIGIN_RANGE_HOURS,
  ORIGIN_RANGE_MAX,
  openPersonAgentDm,
  queueGitHubAppEvent,
  recordCodeSessionPr,
  tellCodeSessionOrigin,
} from "../src";
import { noticeText, QUIET_NOTICES, quietNoticeSql } from "../src/notices";
import { addMember, type Fixture, setup } from "./fixtures";

/**
 * A code session and the conversation it was opened from (ADR 0215 §8, §11; ADR 0029): that conversation becomes the
 * session's context range, its own agent is pointed back to it while everyone in the session reads it, and it is told
 * each milestone once (the pull request opened and merged, the session closed) as a quiet notice that wakes nobody.
 */

setDefaultTimeout(30_000);

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const REPO = "acme/app";
const BRANCH = "agentes/dev/fix-login-1a2b";
const PR_URL = "https://github.com/acme/app/pull/12";

const person = (userId: string) => ({ type: "person" as const, userId });

/** A channel of the workspace with the owner (and `userIds`) in it. */
async function channel(name: string, visibility: "public" | "private" = "public", userIds: string[] = []) {
  const [row] = await f.db
    .insert(schema.channels)
    .values({ orgId: f.org.id, name, kind: "channel", visibility, createdByUserId: f.owner.id })
    .returning();
  if (!row) throw new Error("no channel");
  await f.db
    .insert(schema.channelMembers)
    .values([f.owner.id, ...userIds].map((userId) => ({ orgId: f.org.id, channelId: row.id, userId })));
  return row;
}

/** A message of the owner's in `channelId`, in `threadId` when given, at `at` when given. */
const say = (channelId: string, body: string, options: { threadId?: string; at?: Date; userId?: string } = {}) =>
  insertMessage(f.db, {
    orgId: f.org.id,
    channelId,
    author: person(options.userId ?? f.owner.id),
    body,
    ...(options.threadId ? { threadId: options.threadId } : {}),
    ...(options.at ? { createdAt: options.at } : {}),
  });

/**
 * A session of Dev's on acme/app the owner opened (from `from` when given), with `userIds` in it too, as
 * `createCodeSession` leaves it: its conversation, the root that says where it came from, the row.
 */
async function session(options: { from?: CodeSessionFrom; userIds?: string[]; repo?: string } = {}) {
  const id = crypto.randomUUID();
  const repo = options.repo ?? REPO;
  const [conversation] = await f.db
    .insert(schema.channels)
    .values({
      orgId: f.org.id,
      name: `code-${id.slice(-8)}`,
      kind: "code",
      visibility: "private",
      createdByUserId: f.owner.id,
    })
    .returning();
  const channelId = conversation?.id ?? "";
  const root = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId,
    author: person(f.owner.id),
    body: "Code session: Fix the login",
    meta: {
      codeSession: { sessionId: id, repo, title: "Fix the login", ...(options.from ? { from: options.from } : {}) },
    },
  });
  await f.db
    .insert(schema.channelMembers)
    .values([
      ...[f.owner.id, ...(options.userIds ?? [])].map((userId) => ({ orgId: f.org.id, channelId, userId })),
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
      repo,
      repoDir: `repos/${repo}`,
      title: "Fix the login",
      branch: BRANCH,
      worktreePath: ".worktrees/c-1a2b3c4d",
      worktreeState: "ready",
      createdBy: f.owner.id,
    })
    .returning();
  if (!row) throw new Error("no session");
  return row;
}

/** A session opened from a suggestion in #general (the top level, or the thread of `threadId`). */
async function sessionFromGeneral(options: { threadId?: string; userIds?: string[] } = {}) {
  const suggestion = await say(f.general.id, "This needs a code session", { threadId: options.threadId });
  const from = { channelId: f.general.id, messageId: suggestion.id, threadId: options.threadId ?? null };
  return { row: await session({ from, userIds: options.userIds }), from };
}

const fresh = async (row: CodeSessionRow) =>
  (await f.db.select().from(schema.codeSessions).where(eq(schema.codeSessions.id, row.id)))[0];

/** The `code_session` notices written, oldest first. */
const milestones = () =>
  f.db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.orgId, f.org.id), sql`${schema.messages.meta}->'notice'->>'kind' = 'code_session'`))
    .orderBy(schema.messages.createdAt);

const refsOf = (m?: { meta: Record<string, unknown> }) =>
  (m?.meta.notice as { refs?: Record<string, string> } | undefined)?.refs ?? {};

/** What the session's root keeps of the milestones told (`meta.codeSession.told`). */
const toldOn = async (row: CodeSessionRow) => {
  const [root] = await f.db.select().from(schema.messages).where(eq(schema.messages.id, row.rootMessageId));
  return (root?.meta.codeSession as { told?: Record<string, unknown> } | undefined)?.told;
};

const threadOf = async (rootMessageId: string) =>
  (await f.db.select().from(schema.threads).where(eq(schema.threads.rootMessageId, rootMessageId)))[0];

describe("the conversation it was opened from as its context range (ADR 0029, ADR 0215 §11)", () => {
  test("a channel's last messages of the day before the suggestion, ending at it; never threads, deletions or after", async () => {
    f = await setup();
    const design = await channel("design");
    const now = Date.now();
    const hours = (h: number) => new Date(now - h * 3600_000);
    // Older than the day before: out.
    await say(design.id, "old", { at: hours(ORIGIN_RANGE_HOURS + 2) });
    // 22 messages in the last day, one hour apart, the newest an hour before the suggestion.
    const day = [];
    for (let i = 22; i >= 1; i--) day.push(await say(design.id, `m${i}`, { at: hours(i) }));
    // A reply in a thread and a deleted message are no part of it.
    const reply = await say(design.id, "a reply", { threadId: day[20]?.id, at: hours(0.5) });
    const gone = await say(design.id, "deleted", { at: hours(0.4) });
    await f.db.update(schema.messages).set({ deletedAt: new Date() }).where(eq(schema.messages.id, gone.id));
    const suggestion = await say(design.id, "the suggestion", { at: hours(0.1) });
    await say(design.id, "after it", { at: new Date(now) });
    const root = (await session()).rootMessageId;

    const from = { channelId: design.id, messageId: suggestion.id, threadId: null };
    expect(
      await insertOriginRange(f.db, {
        orgId: f.org.id,
        channelId: design.id,
        rootMessageId: root,
        createdBy: f.owner.id,
        from,
      }),
    ).toBe(true);
    const range = await threadOf(root);
    // The suggestion and the 19 messages before it: the 20 newest of the day, at most.
    expect(ORIGIN_RANGE_MAX).toBe(20);
    expect(range).toMatchObject({
      contextChannelId: design.id,
      contextFirstMessageId: day[3]?.id,
      contextLastMessageId: suggestion.id,
      createdBy: f.owner.id,
    });
    expect(range?.contextLastAt?.getTime()).toBe(suggestion.createdAt.getTime());
    expect([reply.id, gone.id]).not.toContain(range?.contextFirstMessageId);
  });

  test("fewer in the day: it starts at the oldest of the day", async () => {
    f = await setup();
    const design = await channel("design");
    const now = Date.now();
    await say(design.id, "yesterday", { at: new Date(now - (ORIGIN_RANGE_HOURS + 1) * 3600_000) });
    const first = await say(design.id, "this morning", { at: new Date(now - 5 * 3600_000) });
    await say(design.id, "later", { at: new Date(now - 2 * 3600_000) });
    const suggestion = await say(design.id, "the suggestion", { at: new Date(now - 60_000) });
    const root = (await session()).rootMessageId;
    const from = { channelId: design.id, messageId: suggestion.id, threadId: null };
    expect(
      await insertOriginRange(f.db, {
        orgId: f.org.id,
        channelId: design.id,
        rootMessageId: root,
        createdBy: f.owner.id,
        from,
      }),
    ).toBe(true);
    expect(await threadOf(root)).toMatchObject({
      contextFirstMessageId: first.id,
      contextLastMessageId: suggestion.id,
    });
  });

  test("a suggestion in a thread: the thread's root alone", async () => {
    f = await setup();
    await say(f.general.id, "before the thread");
    const top = await say(f.general.id, "the thread's root");
    const suggestion = await say(f.general.id, "the suggestion", { threadId: top.id });
    const root = (await session()).rootMessageId;
    const from = { channelId: f.general.id, messageId: suggestion.id, threadId: top.id };
    expect(
      await insertOriginRange(f.db, {
        orgId: f.org.id,
        channelId: f.general.id,
        rootMessageId: root,
        createdBy: f.owner.id,
        from,
      }),
    ).toBe(true);
    expect(await threadOf(root)).toMatchObject({
      contextChannelId: f.general.id,
      contextFirstMessageId: top.id,
      contextLastMessageId: top.id,
    });
  });

  test("nothing written for a suggestion that isn't there; the row already there stays as it is", async () => {
    f = await setup();
    const first = await say(f.general.id, "first suggestion");
    const second = await say(f.general.id, "second suggestion");
    const gone = await say(f.general.id, "deleted suggestion");
    await f.db.update(schema.messages).set({ deletedAt: new Date() }).where(eq(schema.messages.id, gone.id));
    const root = (await session()).rootMessageId;
    const insert = (from: CodeSessionFrom) =>
      insertOriginRange(f.db, {
        orgId: f.org.id,
        channelId: f.general.id,
        rootMessageId: root,
        createdBy: f.owner.id,
        from,
      });
    // A message that isn't there, a deleted one, a thread that isn't there, a reply named as a top-level message.
    expect(await insert({ channelId: f.general.id, messageId: crypto.randomUUID(), threadId: null })).toBe(false);
    expect(await insert({ channelId: f.general.id, messageId: gone.id, threadId: null })).toBe(false);
    expect(await insert({ channelId: f.general.id, messageId: first.id, threadId: crypto.randomUUID() })).toBe(false);
    const reply = await say(f.general.id, "a reply", { threadId: first.id });
    expect(await insert({ channelId: f.general.id, messageId: reply.id, threadId: null })).toBe(false);
    expect(await threadOf(root)).toBeUndefined();

    expect(await insert({ channelId: f.general.id, messageId: first.id, threadId: null })).toBe(true);
    // A second one for the same root: a conflict, nothing changes.
    expect(await insert({ channelId: f.general.id, messageId: second.id, threadId: null })).toBe(false);
    expect((await threadOf(root))?.contextLastMessageId).toBe(first.id);
    expect(await f.db.select().from(schema.threads).where(eq(schema.threads.rootMessageId, root))).toHaveLength(1);
  });
});

describe("opening a session from a conversation (ADR 0215 §11)", () => {
  /** Dev programs on a computer: a session on a local project needs nothing else. */
  async function coder() {
    const [machine] = await f.db.insert(schema.machines).values({ orgId: f.org.id, name: "Mac" }).returning();
    await f.db
      .update(schema.agents)
      .set({ brain: "claude_code", machineId: machine?.id })
      .where(eq(schema.agents.id, f.agent.id));
  }
  const deps = () => ({ db: f.db, pubsub: f.pubsub, postRequest: async () => {} });
  const input = (from: CodeSessionFrom) => ({ agentId: f.agent.id, repo: "hello-world", text: "Fix the login", from });

  test("an origin its person can't read, or that isn't where it says, is not found, and nothing is opened", async () => {
    f = await setup();
    await coder();
    const member = await addMember(f.db, f.org.id, "member");
    await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: f.general.id, userId: member.id });
    const secret = await channel("secret", "private");
    const hidden = await say(secret.id, "in a channel the member isn't in");
    const top = await say(f.general.id, "top");
    const reply = await say(f.general.id, "reply", { threadId: top.id });
    const gone = await say(f.general.id, "deleted");
    await f.db.update(schema.messages).set({ deletedAt: new Date() }).where(eq(schema.messages.id, gone.id));
    const unreadable: CodeSessionFrom[] = [
      { channelId: secret.id, messageId: hidden.id, threadId: null },
      // A message of another channel than the one it names.
      { channelId: f.general.id, messageId: hidden.id, threadId: null },
      { channelId: f.general.id, messageId: crypto.randomUUID(), threadId: null },
      { channelId: f.general.id, messageId: gone.id, threadId: null },
      // A reply named as a top-level message, a top-level message named as in a thread.
      { channelId: f.general.id, messageId: reply.id, threadId: null },
      { channelId: f.general.id, messageId: top.id, threadId: top.id },
    ];
    for (const from of unreadable) {
      const opening = createCodeSession(deps(), member.id, f.org.id, input(from));
      await expect(opening).rejects.toBeInstanceOf(NotFoundError);
      await expect(opening).rejects.toMatchObject({ message: "Message not found" });
    }
    expect(await f.db.select().from(schema.codeSessions)).toHaveLength(0);
    expect(await f.db.select().from(schema.threads)).toHaveLength(0);
  });

  test("a readable origin is kept on the root and becomes the session's range, in the same transaction", async () => {
    f = await setup();
    await coder();
    const before = await say(f.general.id, "the bug is in the login redirect");
    const suggestion = await say(f.general.id, "open a session for it");
    const from = { channelId: f.general.id, messageId: suggestion.id, threadId: null };
    const view = await createCodeSession(deps(), f.owner.id, f.org.id, input(from));
    expect(view.from).toMatchObject({ ...from, kind: "channel", name: "general" });
    expect(await threadOf(view.rootId)).toMatchObject({
      channelId: view.channelId,
      contextChannelId: f.general.id,
      contextLastMessageId: suggestion.id,
    });
    const range = await threadOf(view.rootId);
    // The day before the suggestion holds `before`, and whatever the workspace started with.
    const [first] = await f.db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.id, range?.contextFirstMessageId ?? ""));
    expect(first?.createdAt.getTime()).toBeLessThanOrEqual(before.createdAt.getTime());
  });
});

describe("the brief points its own agent back to where it was opened (ADR 0215 §11)", () => {
  const brief = (row: CodeSessionRow, agentId = f.agent.id) =>
    codeSessionBrief(f.db, f.org.id, row.channelId, agentId).then((b) => b ?? "");

  test("a channel's message, a thread, a DM: named so, with what to read", async () => {
    f = await setup();
    const { row, from } = await sessionFromGeneral();
    expect(await brief(row)).toContain(
      `It was opened from #general: read more of it with read_conversation (message ${from.messageId}) when the request needs it.`,
    );
    const top = await say(f.general.id, "a thread");
    const inThread = await sessionFromGeneral({ threadId: top.id });
    expect(await brief(inThread.row)).toContain(
      `It was opened from a thread in #general: read more of it with read_conversation (thread_id ${top.id})`,
    );
    const dm = await openPersonAgentDm(f.db, f.org.id, f.owner.id, f.agent.id);
    const asked = await say(dm.id, "can you fix the login?");
    const fromDm = await session({ from: { channelId: dm.id, messageId: asked.id, threadId: null } });
    const text = await brief(fromDm);
    expect(text).toContain("It was opened from your DM with the person who opened it:");
    expect(text).not.toContain(dm.name);
  });

  test("only while everyone in the session reads it, it isn't archived, and only for its own agent", async () => {
    f = await setup();
    const member = await addMember(f.db, f.org.id, "member");
    const { row } = await sessionFromGeneral();
    expect(await brief(row)).toContain("It was opened from #general");
    // An agent called in reads nothing of it.
    expect(await brief(row, crypto.randomUUID())).not.toContain("It was opened from");
    // Someone in the session who isn't in #general: its words stay there.
    await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: row.channelId, userId: member.id });
    expect(await brief(row)).not.toContain("It was opened from");
    await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: f.general.id, userId: member.id });
    expect(await brief(row)).toContain("It was opened from #general");
    // Archived: nothing to read there.
    const design = await channel("design", "public", [member.id]);
    const suggestion = await say(design.id, "a suggestion");
    const fromDesign = await session({
      from: { channelId: design.id, messageId: suggestion.id, threadId: null },
      userIds: [member.id],
    });
    expect(await brief(fromDesign)).toContain("It was opened from #design");
    await f.db.update(schema.channels).set({ archivedAt: new Date() }).where(eq(schema.channels.id, design.id));
    expect(await brief(fromDesign)).not.toContain("It was opened from");
    // A session opened from Code itself has none.
    expect(await brief(await session())).not.toContain("It was opened from");
  });
});

describe("milestones told once where it was opened (ADR 0215 §8)", () => {
  test("a quiet notice from its agent there, in the thread it came from, waking nobody", async () => {
    f = await setup();
    const top = await say(f.general.id, "a thread");
    const { row } = await sessionFromGeneral({ threadId: top.id });
    const events = f.listen(f.general.id);
    expect(await tellCodeSessionOrigin(f, row, "pr_opened", { number: 12, url: PR_URL })).toBe(true);
    const [notice] = await milestones();
    expect(notice).toMatchObject({ channelId: f.general.id, threadId: top.id, authorAgentId: f.agent.id });
    expect(notice?.meta.notice).toMatchObject({ kind: "code_session", from: 'Code session "Fix the login"' });
    expect(refsOf(notice)).toEqual({
      sessionId: row.id,
      milestone: "pr_opened",
      title: "Fix the login",
      repo: REPO,
      number: "12",
      url: PR_URL,
    });
    expect(noticeText(notice?.meta, true)).toBe(
      `[Code session "Fix the login"]: Its pull request #12 is open (acme/app): ${PR_URL}. You are told here because the session was opened from this conversation; nothing to do unless someone asks.`,
    );
    // No run: nobody is woken, and previews, unread counts and search skip it.
    expect(
      await f.db
        .select()
        .from(schema.agentRuns)
        .where(eq(schema.agentRuns.triggerMessageId, notice?.id ?? "")),
    ).toEqual([]);
    expect(QUIET_NOTICES).toContain("code_session");
    const [quiet] = rowsOf<{ quiet: boolean }>(
      await f.db.execute(
        sql`select ${quietNoticeSql(sql`m.meta`)} as quiet from messages m where m.id = ${notice?.id ?? ""}::uuid`,
      ),
    );
    expect(quiet?.quiet).toBe(true);
    // People see it arrive.
    expect(events.some((e) => e.type === "message.created")).toBe(true);
    expect(await toldOn(row)).toEqual({ pr_opened: 12 });
  });

  test("each milestone once: the claim on the root; another pull request is told again", async () => {
    f = await setup();
    const { row } = await sessionFromGeneral();
    expect(await tellCodeSessionOrigin(f, row, "pr_opened", { number: 12, url: PR_URL })).toBe(true);
    expect(await tellCodeSessionOrigin(f, row, "pr_opened", { number: 12, url: PR_URL })).toBe(false);
    // Two events at once: one of them tells it.
    const both = await Promise.all([
      tellCodeSessionOrigin(f, row, "pr_merged", { number: 12 }),
      tellCodeSessionOrigin(f, row, "pr_merged", { number: 12 }),
    ]);
    expect(both.filter(Boolean)).toHaveLength(1);
    // A merge told counts as its opening told.
    expect(await tellCodeSessionOrigin(f, row, "pr_opened", { number: 12 })).toBe(false);
    expect(await tellCodeSessionOrigin(f, row, "pr_opened", { number: 13 })).toBe(true);
    expect(await tellCodeSessionOrigin(f, row, "closed", { by: "Ana" })).toBe(true);
    expect(await tellCodeSessionOrigin(f, row, "closed", { by: "Ana" })).toBe(false);
    expect((await milestones()).map((m) => [refsOf(m).milestone, refsOf(m).number])).toEqual([
      ["pr_opened", "12"],
      ["pr_merged", "12"],
      ["pr_opened", "13"],
      ["closed", undefined],
    ]);
    expect(await toldOn(row)).toMatchObject({ pr_opened: 13, pr_merged: 12, closed: expect.any(String) });
  });

  test("nothing told: no origin, an origin archived, an agent no longer there, a pull request with no number", async () => {
    f = await setup();
    // Opened from Code itself.
    const own = await session();
    expect(await tellCodeSessionOrigin(f, own, "pr_opened", { number: 12 })).toBe(false);
    // A pull request it doesn't know the number of.
    const { row } = await sessionFromGeneral();
    expect(await tellCodeSessionOrigin(f, row, "pr_opened")).toBe(false);
    // The agent was taken out of the conversation it was opened from: it no longer answers there.
    await f.db
      .delete(schema.channelMembers)
      .where(and(eq(schema.channelMembers.channelId, f.general.id), eq(schema.channelMembers.agentId, f.agent.id)));
    expect(await tellCodeSessionOrigin(f, row, "pr_opened", { number: 12 })).toBe(false);
    // Nothing was claimed meanwhile: back there, it is told.
    expect(await toldOn(row)).toBeUndefined();
    await f.db
      .insert(schema.channelMembers)
      .values({ orgId: f.org.id, channelId: f.general.id, agentId: f.agent.id, autoReply: true });
    expect(await tellCodeSessionOrigin(f, row, "pr_opened", { number: 12 })).toBe(true);
    // An archived origin hears nothing more.
    const design = await channel("design");
    await f.db
      .insert(schema.channelMembers)
      .values({ orgId: f.org.id, channelId: design.id, agentId: f.agent.id, autoReply: true });
    const suggestion = await say(design.id, "a suggestion");
    const fromDesign = await session({ from: { channelId: design.id, messageId: suggestion.id, threadId: null } });
    await f.db.update(schema.channels).set({ archivedAt: new Date() }).where(eq(schema.channels.id, design.id));
    expect(await tellCodeSessionOrigin(f, fromDesign, "closed", { by: "Ana" })).toBe(false);
    expect((await milestones()).map((m) => refsOf(m).milestone)).toEqual(["pr_opened"]);
  });

  test("the pull request recorded is told opened, unless the merge tells it; the same one again adds nothing", async () => {
    f = await setup();
    const { row } = await sessionFromGeneral();
    const pr = { number: 12, url: PR_URL };
    await recordCodeSessionPr(f, f.org.id, "Acme/App", BRANCH, pr);
    expect(await fresh(row)).toMatchObject({ prNumber: 12, prUrl: PR_URL });
    await recordCodeSessionPr(f, f.org.id, REPO, BRANCH, pr);
    expect((await milestones()).map((m) => refsOf(m).milestone)).toEqual(["pr_opened"]);
    // Recorded only (a merge heard before its opening): kept, not told.
    const other = await sessionFromGeneral();
    await f.db
      .update(schema.codeSessions)
      .set({ branch: "agentes/dev/other-9f9f" })
      .where(eq(schema.codeSessions.id, other.row.id));
    await recordCodeSessionPr(f, f.org.id, REPO, "agentes/dev/other-9f9f", { number: 14, url: null }, { tell: false });
    expect(await fresh(other.row)).toMatchObject({ prNumber: 14 });
    expect(await milestones()).toHaveLength(1);
  });

  test("a merge is told once, on a closed session too, and keeps its pull request on it", async () => {
    f = await setup();
    const { row } = await sessionFromGeneral();
    await f.db.update(schema.codeSessions).set({ archivedAt: new Date() }).where(eq(schema.codeSessions.id, row.id));
    // A closed session is found only when asked for.
    expect(await codeSessionOnBranch(f.db, f.org.id, REPO, BRANCH)).toBeNull();
    expect((await codeSessionOnBranch(f.db, f.org.id, REPO, BRANCH, { archived: true }))?.id).toBe(row.id);
    expect(await codeSessionPrMerged(f, f.org.id, REPO, BRANCH, { number: 12, url: PR_URL })).toBe(true);
    expect(await fresh(row)).toMatchObject({ prNumber: 12, prUrl: PR_URL });
    expect(await codeSessionPrMerged(f, f.org.id, REPO, BRANCH, { number: 12, url: PR_URL })).toBe(false);
    const [merged] = await milestones();
    expect(refsOf(merged)).toMatchObject({ milestone: "pr_merged", number: "12" });
    expect(noticeText(merged?.meta, false)).toContain("Its pull request #12 was merged (acme/app).");
    // An open session on that branch is the one a merge reaches.
    const open = await sessionFromGeneral();
    expect((await codeSessionOnBranch(f.db, f.org.id, REPO, BRANCH, { archived: true }))?.id).toBe(open.row.id);
    // No session on that branch: nothing.
    expect(await codeSessionPrMerged(f, f.org.id, REPO, "agentes/dev/none-0000", { number: 3, url: null })).toBe(false);
  });

  test("closing tells who closed it", async () => {
    f = await setup();
    const { row } = await sessionFromGeneral();
    await archiveCodeSession({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, row.id);
    const [closed] = await milestones();
    expect(refsOf(closed)).toEqual({
      sessionId: row.id,
      milestone: "closed",
      title: "Fix the login",
      repo: REPO,
      by: "ana",
    });
    expect(noticeText(closed?.meta, true)).toContain("ana closed it; its branch stays.");
    expect((await fresh(row))?.archivedAt).not.toBeNull();
  });
});

describe("GitHub's events on the session's branch (ADR 0215 §8)", () => {
  const MEMBER_GH = { id: 1001, login: "ana-gh", type: "User" };
  const base = { installation: { id: 7 }, repository: { full_name: REPO }, sender: MEMBER_GH };
  const pullRequest = { number: 12, body: "", html_url: PR_URL, head: { ref: BRANCH, sha: "a".repeat(40) } };
  const opened = { ...base, action: "opened", pull_request: pullRequest };
  const merged = { ...base, action: "closed", pull_request: { ...pullRequest, merged: true } };

  async function installed() {
    await f.db.insert(schema.githubAppInstallations).values({
      orgId: f.org.id,
      installationId: 7,
      accountLogin: "acme",
      accountType: "Organization",
      createdByUserId: f.owner.id,
    });
  }

  /** Queues what GitHub sent, then runs the jobs queued (as a worker would). */
  async function deliver(payload: Record<string, unknown>, delivery = crypto.randomUUID()) {
    await queueGitHubAppEvent(f.db, { event: "pull_request", delivery, payload, slug: "agentes-chat" });
    const jobs = await f.db
      .select()
      .from(schema.outbox)
      .where(and(eq(schema.outbox.kind, GITHUB_EVENT_JOB), eq(schema.outbox.status, "pending")));
    for (const job of jobs) {
      await f.handlers[GITHUB_EVENT_JOB]?.(job, { finalAttempt: false });
      await f.db.update(schema.outbox).set({ status: "done" }).where(eq(schema.outbox.id, job.id));
    }
  }

  test("opened, then merged: each told once", async () => {
    f = await setup();
    await installed();
    const { row } = await sessionFromGeneral();
    await deliver(opened);
    await deliver(opened);
    expect(await fresh(row)).toMatchObject({ prNumber: 12, prUrl: PR_URL });
    await deliver(merged);
    await deliver(merged);
    expect((await milestones()).map((m) => refsOf(m).milestone)).toEqual(["pr_opened", "pr_merged"]);
  });

  test("a merge heard before its opening: the pull request kept, told only as the merge", async () => {
    f = await setup();
    await installed();
    const { row } = await sessionFromGeneral();
    await deliver(merged);
    expect(await fresh(row)).toMatchObject({ prNumber: 12, prUrl: PR_URL });
    expect((await milestones()).map((m) => refsOf(m).milestone)).toEqual(["pr_merged"]);
    // Its opening heard late says nothing more.
    await deliver(opened);
    expect(await milestones()).toHaveLength(1);
  });
});

describe("the card of a milestone where it was told (codeSessionLink)", () => {
  test("where the session stands now, whether this person is in it, and not found for anyone else", async () => {
    f = await setup();
    const member = await addMember(f.db, f.org.id, "member");
    await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: f.general.id, userId: member.id });
    const outsider = await addMember(f.db, f.org.id, "member", "bia");
    const { row } = await sessionFromGeneral();
    await f.db
      .update(schema.codeSessions)
      .set({ files: 2, added: 3, removed: 1, statAt: new Date() })
      .where(eq(schema.codeSessions.id, row.id));
    await tellCodeSessionOrigin(f, row, "pr_opened", { number: 12, url: PR_URL });
    const [notice] = await milestones();
    const link = (userId = f.owner.id, messageId = notice?.id ?? "") =>
      codeSessionLink(f.db, userId, f.org.id, messageId);

    // Told, but the pull request isn't on the row (yet): open.
    expect(await link()).toMatchObject({
      sessionId: row.id,
      title: "Fix the login",
      repo: REPO,
      local: false,
      agentId: f.agent.id,
      state: "open",
      pr: null,
      stat: { files: 2, added: 3, removed: 1 },
      member: true,
    });
    await f.db
      .update(schema.codeSessions)
      .set({ prNumber: 12, prUrl: PR_URL })
      .where(eq(schema.codeSessions.id, row.id));
    expect(await link()).toMatchObject({ state: "pr", pr: { number: 12, url: PR_URL }, member: true });
    // Someone who reads #general but isn't in the session sees the card, with nothing to open.
    expect(await link(member.id)).toMatchObject({ state: "pr", member: false });
    // Closed: nobody opens it.
    await f.db.update(schema.codeSessions).set({ archivedAt: new Date() }).where(eq(schema.codeSessions.id, row.id));
    expect(await link()).toMatchObject({ state: "closed", member: false });
    // Merged, as told there: merged, closed or not.
    await tellCodeSessionOrigin(f, row, "pr_merged", { number: 12 });
    expect(await link()).toMatchObject({ state: "merged" });

    // Not found: someone who can't read #general, a message that isn't such a notice, one that doesn't exist.
    await expect(link(outsider.id)).rejects.toBeInstanceOf(NotFoundError);
    const plain = await say(f.general.id, "just a message");
    await expect(link(f.owner.id, plain.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(link(f.owner.id, crypto.randomUUID())).rejects.toBeInstanceOf(NotFoundError);
    // A notice about it written anywhere but where the session came from.
    const design = await channel("design");
    const elsewhere = await insertMessage(f.db, {
      orgId: f.org.id,
      channelId: design.id,
      author: { type: "agent", agentId: f.agent.id, runId: null, hop: 0, stretchId: null },
      body: "x",
      meta: notice?.meta ?? {},
    });
    await expect(link(f.owner.id, elsewhere.id)).rejects.toBeInstanceOf(NotFoundError);
    // Deleted.
    await f.db
      .update(schema.messages)
      .set({ deletedAt: new Date() })
      .where(eq(schema.messages.id, notice?.id ?? ""));
    await expect(link()).rejects.toBeInstanceOf(NotFoundError);
  });
});
