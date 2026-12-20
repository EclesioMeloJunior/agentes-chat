import { afterEach, describe, expect, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import { systemText, textOf } from "@agenteschat/providers";
import {
  addRunStep,
  createContextToolSource,
  describeMessages,
  indexSource,
  insertContextItem,
  insertMessage,
  learnRun,
  memoryVisibleChannels,
  type NewContextItem,
  openPersonAgentDm,
  retrieveForRun,
  type ToolContext,
  userVisibleChannels,
} from "../src";
import { addMember, type Fixture, setup } from "./fixtures";

/**
 * A code session in its people's other conversations (ADR 0215 §19): its agent recalls what happened there, and the
 * memory it kept there comes in, only where everyone also reads the session (its person's DM with the agent, for one),
 * never in background work; its CLI's own steps count as past work (§7); its agent reads around the conversation it was
 * opened from (§11); people's memory views name it by its title.
 */

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const LEARN = "You keep the memory of an AI agent";
let learnPrompts: string[] = [];
let learnOutput: { items: unknown[]; skill_fixes: unknown[] } = { items: [], skill_fixes: [] };

async function world() {
  learnPrompts = [];
  learnOutput = { items: [], skill_fixes: [] };
  f = await setup({
    contextTools: true,
    reply: (req) => {
      if (!systemText(req.system).includes(LEARN)) return { chunks: ["ok"] };
      learnPrompts.push(textOf(req.messages.at(-1)?.content ?? ""));
      return { chunks: [JSON.stringify(learnOutput)] };
    },
  });
  const bob = await addMember(f.db, f.org.id, "member", "bob");
  const dm = await openPersonAgentDm(f.db, f.org.id, f.owner.id, f.agent.id);
  return { bob, dm };
}

/** Dev's session on acme/app read by `people`; `from`: the conversation it was opened from. */
async function session(
  people: string[],
  options: {
    title?: string;
    archived?: boolean;
    helpers?: string[];
    from?: { channelId: string; messageId: string; threadId: string | null };
  } = {},
) {
  const id = crypto.randomUUID();
  const title = options.title ?? "Fix the coupon banner";
  const [channel] = await f.db
    .insert(schema.channels)
    .values({
      orgId: f.org.id,
      name: `code-${id.slice(-8)}`,
      kind: "code",
      visibility: "private",
      createdByUserId: f.owner.id,
      ...(options.archived ? { archivedAt: new Date() } : {}),
    })
    .returning();
  if (!channel) throw new Error("no channel");
  await f.db.insert(schema.channelMembers).values([
    ...people.map((userId) => ({ orgId: f.org.id, channelId: channel.id, userId })),
    ...[f.agent.id, ...(options.helpers ?? [])].map((agentId) => ({
      orgId: f.org.id,
      channelId: channel.id,
      agentId,
    })),
  ]);
  const root = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: channel.id,
    author: { type: "person", userId: f.owner.id },
    body: `Code session: ${title}`,
    meta: {
      codeSession: { sessionId: id, repo: "acme/app", title, ...(options.from ? { from: options.from } : {}) },
    },
  });
  await f.db.insert(schema.codeSessions).values({
    id,
    orgId: f.org.id,
    channelId: channel.id,
    rootMessageId: root.id,
    agentId: f.agent.id,
    repo: "acme/app",
    repoDir: "repos/acme/app",
    title,
    branch: `agentes/dev/coupon-${id.slice(-4)}`,
    worktreePath: `.worktrees/c-${id.slice(-8)}`,
    worktreeState: "ready",
    createdBy: f.owner.id,
    ...(options.archived ? { archivedAt: new Date() } : {}),
  });
  return { channelId: channel.id, rootId: root.id };
}

/** A run of `agentId` in `channelId` over Ana's message `body` (a routine's when `background`), and its tool context. */
async function runIn(
  channelId: string,
  body = "@dev oi",
  options: { background?: boolean; agentId?: string; userId?: string; status?: "running" | "done" } = {},
): Promise<ToolContext> {
  const trigger = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId,
    author: { type: "person", userId: options.userId ?? f.owner.id },
    body,
  });
  const agentId = options.agentId ?? f.agent.id;
  const [run] = await f.db
    .insert(schema.agentRuns)
    .values({
      orgId: f.org.id,
      agentId,
      channelId,
      threadRootId: trigger.id,
      triggerMessageId: trigger.id,
      trigger: "mention",
      hop: 1,
      background: options.background ?? false,
      status: options.status ?? "running",
    })
    .returning();
  if (!run) throw new Error("no run");
  return {
    db: f.db,
    orgId: f.org.id,
    agentId,
    runId: run.id,
    channelId,
    threadRootId: trigger.id,
    triggerMessageId: trigger.id,
    ...(options.background ? { background: true } : {}),
  };
}

const tool = async (ctx: ToolContext, name: string, input: Record<string, unknown>) => {
  const found = (await createContextToolSource(f.context).tools(ctx)).find((t) => t.name === name);
  if (!found) throw new Error(`no ${name}`);
  return found.execute(input, ctx);
};

/** A call of the brain's own on `ctx`'s run, as the executor keeps it (`context` step, `cliTool`). */
const cli = (ctx: ToolContext, call: Record<string, unknown>) =>
  addRunStep(f.db, { id: ctx.runId, orgId: ctx.orgId }, "context", {
    cliTool: { id: crypto.randomUUID(), ok: true, ...call },
  });

const today = () => new Date().toISOString().slice(0, 10);

describe("recall reaches a session where everyone reads it, never in background work", () => {
  test("search_context: its CLI steps and its messages from the person's DM; not from a background run or a channel others read", async () => {
    const { dm } = await world();
    const s = await session([f.owner.id]);
    const worked = await runIn(s.channelId, "@dev the coupon banner", { status: "done" });
    await cli(worked, { name: "Bash", verb: "run", target: "bun test coupon-banner", meta: { passed: 3 } });
    await cli(worked, { name: "Edit", verb: "edit", target: "src/coupon-banner.ts", ok: false });
    await cli(worked, { name: "Read", verb: "read", target: "src/coupon-banner.test.ts" });
    const said = await insertMessage(f.db, {
      orgId: f.org.id,
      channelId: s.channelId,
      author: { type: "person", userId: f.owner.id },
      body: "the coupon banner overlaps the cart total",
    });
    await indexSource(f.context, { orgId: f.org.id, kind: "message", sourceId: said.id });

    const fromDm = String((await tool(await runIn(dm.id), "search_context", { query: "coupon banner" })).content);
    expect(fromDm).toContain(`[your earlier step] (${today()}) ran \`bun test coupon-banner\` (3 passed) (ok)`);
    expect(fromDm).toContain(`[your earlier step] (${today()}) edited src/coupon-banner.ts (error)`);
    // A read only looks: never a line of past work.
    expect(fromDm).not.toContain("coupon-banner.test.ts");
    expect(fromDm).toContain("the coupon banner overlaps the cart total");

    const background = String(
      (await tool(await runIn(dm.id, "@dev oi", { background: true }), "search_context", { query: "coupon banner" }))
        .content,
    );
    expect(background).not.toContain("coupon");
    // Bob may open #general and reads nothing of Ana's session.
    const general = String(
      (await tool(await runIn(f.general.id), "search_context", { query: "coupon banner" })).content,
    );
    expect(general).not.toContain("coupon");
  });

  test("read_conversation: a session's message from the person's DM, never from a background run", async () => {
    const { dm } = await world();
    const s = await session([f.owner.id]);
    const said = await insertMessage(f.db, {
      orgId: f.org.id,
      channelId: s.channelId,
      author: { type: "person", userId: f.owner.id },
      body: "the coupon banner overlaps the cart total",
    });
    const fromDm = await tool(await runIn(dm.id), "read_conversation", { message: said.id });
    expect(fromDm.isError).toBeFalsy();
    expect(fromDm.content).toContain("the coupon banner overlaps the cart total");
    expect(fromDm.content).toContain('the code session "Fix the coupon banner"');
    const background = await tool(await runIn(dm.id, "@dev oi", { background: true }), "read_conversation", {
      message: said.id,
    });
    expect(background.isError).toBe(true);
    const general = await tool(await runIn(f.general.id), "read_conversation", { message: said.id });
    expect(general.isError).toBe(true);
  });

  test("retrieveForRun: a session's memory comes in only with withSessions, and only where everyone reads it", async () => {
    const { dm } = await world();
    const s = await session([f.owner.id]);
    const item = await insertContextItem(f.db, {
      orgId: f.org.id,
      kind: "fact",
      scopeType: "agent",
      scopeId: f.agent.id,
      agentId: f.agent.id,
      channelIds: [s.channelId],
      content: "The coupon banner sits above the cart total.",
      evidence: [{ type: "self", ref: f.agent.id, agentId: f.agent.id, at: new Date().toISOString() }],
      createdByKind: "agent",
      createdById: f.agent.id,
    } satisfies NewContextItem);
    await indexSource(f.context, { orgId: f.org.id, kind: "context_item", sourceId: item.id });
    const memory = async (channelId: string, withSessions?: boolean) =>
      (
        await retrieveForRun(f.context, {
          orgId: f.org.id,
          agentId: f.agent.id,
          channelId,
          text: "where is the coupon banner?",
          personIds: [f.owner.id],
          ...(withSessions === undefined ? {} : { withSessions }),
        })
      ).text;
    expect(await memory(dm.id, true)).toContain("The coupon banner sits above the cart total.");
    // Off by default: the executor turns it on only for runs that aren't background work.
    expect(await memory(dm.id)).not.toContain("coupon banner");
    expect(await memory(dm.id, false)).not.toContain("coupon banner");
    expect(await memory(f.general.id, true)).not.toContain("coupon banner");
    // In the session itself it comes in as any memory of the conversation.
    expect(await memory(s.channelId)).toContain("The coupon banner sits above the cart total.");
  });
});

describe("remember in a session", () => {
  const save = (ctx: ToolContext, everywhere: boolean) =>
    tool(ctx, "remember", {
      content: "Ana wants the tests run before each commit.",
      kind: "preference",
      basis: "person_said",
      everywhere,
    });

  test("everywhere from a session only its person reads: kept for that person alone, like their DM", async () => {
    await world();
    const s = await session([f.owner.id]);
    const res = await save(await runIn(s.channelId, "roda os testes antes de cada commit, sempre"), true);
    expect(res.content).toContain("it holds in all your conversations with this person");
    const [item] = await f.db.select().from(schema.contextItems);
    expect(item).toMatchObject({ scopeType: "person", scopeId: f.owner.id, channelIds: [] });
  });

  test("everywhere from a session others read too: the agent's own, everywhere", async () => {
    const { bob } = await world();
    const s = await session([f.owner.id, bob.id]);
    const res = await save(await runIn(s.channelId, "roda os testes antes de cada commit, sempre"), true);
    expect(res.content).toContain("it holds in all your conversations.");
    const [item] = await f.db.select().from(schema.contextItems);
    expect(item).toMatchObject({ scopeType: "agent", scopeId: f.agent.id, channelIds: [] });
  });

  test("kept in the session: there, and where everyone also reads the session", async () => {
    await world();
    const s = await session([f.owner.id]);
    const res = await save(await runIn(s.channelId, "roda os testes antes de cada commit"), false);
    expect(res.content).toContain(
      "it holds in this session, and in your other conversations whose people all take part in it (your DM with them, for one)",
    );
    const [item] = await f.db.select().from(schema.contextItems);
    expect(item?.channelIds).toEqual([s.channelId]);
  });
});

describe("the conversation a session was opened from", () => {
  /** Ana and Bob's private #ops, Dev in it; a few top-level messages and a thread. */
  async function origin() {
    const { bob } = await world();
    const [ops] = await f.db
      .insert(schema.channels)
      .values({ orgId: f.org.id, name: "ops", kind: "channel", visibility: "private", createdByUserId: f.owner.id })
      .returning();
    if (!ops) throw new Error("no channel");
    await f.db.insert(schema.channelMembers).values([
      { orgId: f.org.id, channelId: ops.id, userId: f.owner.id },
      { orgId: f.org.id, channelId: ops.id, userId: bob.id },
      { orgId: f.org.id, channelId: ops.id, agentId: f.agent.id },
    ]);
    const post = (body: string, threadId?: string) =>
      insertMessage(f.db, {
        orgId: f.org.id,
        channelId: ops.id,
        ...(threadId ? { threadId } : {}),
        author: { type: "person", userId: f.owner.id },
        body,
      });
    const before = await post("the checkout total is off by the coupon");
    const asked = await post("@dev can you fix the coupon line?");
    const reply = await post("only on mobile", asked.id);
    return { bob, ops: ops.id, before, asked, reply };
  }

  test("its own agent reads around the message it was opened from, and the thread it was opened in", async () => {
    const o = await origin();
    const s = await session([f.owner.id], {
      from: { channelId: o.ops, messageId: o.asked.id, threadId: null },
    });
    const ctx = await runIn(s.channelId);
    const around = await tool(ctx, "read_conversation", { message: o.asked.id });
    expect(around.isError).toBeFalsy();
    // More than the message alone: the conversation around it.
    expect(around.content).toContain("the checkout total is off by the coupon");
    expect(around.content).toContain("@dev can you fix the coupon line?");
    // Opened from the top level: a reply in a thread there isn't read by its id; a top-level message's thread is (the
    // people check is the whole conversation's).
    expect((await tool(ctx, "read_conversation", { message: o.reply.id })).isError).toBe(true);
    expect((await tool(ctx, "read_conversation", { thread_id: o.asked.id })).content).toContain("only on mobile");

    const inThread = await session([f.owner.id], {
      title: "Mobile coupon",
      from: { channelId: o.ops, messageId: o.reply.id, threadId: o.asked.id },
    });
    const thread = await tool(await runIn(inThread.channelId), "read_conversation", { thread_id: o.asked.id });
    expect(thread.isError).toBeFalsy();
    expect(thread.content).toContain("only on mobile");
    expect(thread.content).not.toContain("the checkout total is off by the coupon");
  });

  test("never for an agent called in, a person not in it, or once it is archived", async () => {
    const o = await origin();
    const from = { channelId: o.ops, messageId: o.asked.id, threadId: null };
    const [ivy] = await f.db
      .insert(schema.agents)
      .values({ orgId: f.org.id, name: "Ivy", handle: "ivy", role: "QA", model: "claude-sonnet-5-5" })
      .returning();
    if (!ivy) throw new Error("no agent");
    const s = await session([f.owner.id], { helpers: [ivy.id], from });
    const helper = await runIn(s.channelId, "@ivy olha isso", { agentId: ivy.id });
    expect((await tool(helper, "read_conversation", { message: o.asked.id })).isError).toBe(true);
    // A session someone not in #ops reads: what #ops says isn't repeated there.
    const carol = await addMember(f.db, f.org.id, "member", "carol");
    const shared = await session([f.owner.id, carol.id], { title: "Shared", from });
    expect((await tool(await runIn(shared.channelId), "read_conversation", { message: o.asked.id })).isError).toBe(
      true,
    );
    // The origin archived.
    const own = await runIn((await session([f.owner.id], { title: "Own", from })).channelId);
    expect((await tool(own, "read_conversation", { message: o.asked.id })).isError).toBeFalsy();
    await f.db.update(schema.channels).set({ archivedAt: new Date() }).where(eq(schema.channels.id, o.ops));
    expect((await tool(own, "read_conversation", { message: o.asked.id })).isError).toBe(true);
  });
});

describe("a session as a place", () => {
  test("describeMessages names a session by its title, quoted; a code conversation with no session by none", async () => {
    await world();
    const s = await session([f.owner.id], { title: 'Fix "the" banner' });
    const m = await insertMessage(f.db, {
      orgId: f.org.id,
      channelId: s.channelId,
      author: { type: "person", userId: f.owner.id },
      body: "oi",
    });
    const [described] = await describeMessages(f.db, f.org.id, [m.id]);
    expect(described?.where).toBe('the code session "Fix \\"the\\" banner"');
    await f.db.delete(schema.codeSessions).where(eq(schema.codeSessions.channelId, s.channelId));
    expect((await describeMessages(f.db, f.org.id, [m.id]))[0]?.where).toBe("a code session");
    const [general] = await describeMessages(f.db, f.org.id, [
      (
        await insertMessage(f.db, {
          orgId: f.org.id,
          channelId: f.general.id,
          author: { type: "person", userId: f.owner.id },
          body: "oi",
        })
      ).id,
    ]);
    expect(general?.where).toBe("#general");
  });

  test("userVisibleChannels with archived 'code': closed sessions, no other archived conversation", async () => {
    await world();
    const open = await session([f.owner.id], { title: "Open" });
    const closed = await session([f.owner.id], { title: "Closed", archived: true });
    const [old] = await f.db
      .insert(schema.channels)
      .values({
        orgId: f.org.id,
        name: "old",
        kind: "channel",
        visibility: "private",
        createdByUserId: f.owner.id,
        archivedAt: new Date(),
      })
      .returning();
    if (!old) throw new Error("no channel");
    await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: old.id, userId: f.owner.id });
    const seen = async (archived?: boolean | "code") =>
      new Set(await userVisibleChannels(f.db, f.org.id, f.owner.id, archived === undefined ? {} : { archived }));
    const live = await seen();
    expect([live.has(open.channelId), live.has(closed.channelId), live.has(old.id)]).toEqual([true, false, false]);
    const code = await seen("code");
    expect([code.has(open.channelId), code.has(closed.channelId), code.has(old.id)]).toEqual([true, true, false]);
    const all = await seen(true);
    expect([all.has(open.channelId), all.has(closed.channelId), all.has(old.id)]).toEqual([true, true, true]);
    expect(new Set(await memoryVisibleChannels(f.db, f.org.id, f.owner.id))).toEqual(code);
  });
});

describe("learning reads a run's CLI work", () => {
  test("its lines of work follow the tool calls, a fetch read as outside, each one citable", async () => {
    await world();
    const ctx = await runIn(f.general.id, "@dev fix the cart and check the docs", { status: "done" });
    const run = { id: ctx.runId, orgId: ctx.orgId };
    await addRunStep(f.db, run, "tool_call", { toolUseId: "tu_1", name: "search_context", input: { query: "cart" } });
    await addRunStep(f.db, run, "tool_result", {
      toolUseId: "tu_1",
      name: "search_context",
      content: "No results.",
      isError: false,
    });
    await cli(ctx, { name: "Read", verb: "read", target: "src/cart.ts" });
    await cli(ctx, { name: "Bash", verb: "run", target: "bun test cart", meta: { passed: 14 } });
    await cli(ctx, { name: "WebFetch", verb: "fetch", target: "https://docs.example.com/cart" });
    learnOutput = {
      items: [
        {
          kind: "fact",
          scope: "own",
          about_person: "",
          title: "Cart docs",
          content: "The cart docs live at docs.example.com/cart.",
          refs: ["m1", "s3"],
        },
      ],
      skill_fixes: [],
    };
    const learned = await learnRun(f.context, { orgId: f.org.id, runId: ctx.runId });
    const prompt = learnPrompts.at(-1) ?? "";
    const calls = prompt.slice(prompt.indexOf("Tool calls:"));
    expect(calls).toContain("s1 search_context(cart) → No results.");
    expect(calls).toContain("s2 Bash(bun test cart) → 14 passed");
    expect(calls).toContain("s3 [outside] WebFetch(https://docs.example.com/cart) → ok");
    expect(calls).not.toContain("src/cart.ts");
    // What it cites of the CLI's work is that work: read from outside, so trusted low.
    expect(learned.saved.map((s) => s.trust)).toEqual(["low"]);
  });
});
