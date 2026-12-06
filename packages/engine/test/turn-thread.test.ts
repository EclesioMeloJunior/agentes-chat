import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import type { RealtimeEvent } from "@agenteschat/adapters";
import { asc, eq, schema } from "@agenteschat/db";
import type { ModelRequest } from "@agenteschat/providers";
import {
  addChannelMember,
  createAgentRuns,
  createChannel,
  drainOutbox,
  openDm,
  postPersonMessage,
  SAY_NOW_TOOL,
  type ToolSource,
  updateChannel,
} from "../src";
import { closeDoneTurnThread } from "../src/turn-thread";
import { type Fixture, setup } from "./fixtures";

/**
 * Where a turn's messages go (ADR 0261, addendum of 2026-12-05). With the channel's "replies in threads" switch off,
 * everything a run asked in the main timeline posts stays there: its `say_now` line, its own words and its answer. A
 * person who wrote inside a thread gets the answer there. With the switch on, the run answers under the message that
 * asked it, and that thread closes itself when the run ends with nothing waiting.
 */

setDefaultTimeout(60_000);

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const LINE = "Certo, vou levantar os números do mês.";
const ANSWER = "Receita de novembro: 42 assinaturas novas, 3 cancelamentos.";

const say = (body: string, channelId = f.general.id, threadId?: string) =>
  postPersonMessage({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, channelId, {
    body,
    ...(threadId ? { threadId } : {}),
  });
const runs = () => f.db.select().from(schema.agentRuns).orderBy(asc(schema.agentRuns.createdAt));
const threadOf = async (rootId: string) =>
  (await f.db.select().from(schema.threads).where(eq(schema.threads.rootMessageId, rootId)))[0];
const posts = async () =>
  (await f.db.select().from(schema.messages).orderBy(asc(schema.messages.createdAt))).filter(
    (m) => m.authorAgentId === f.agent.id,
  );
const asked = (req: ModelRequest | undefined, words: string) => JSON.stringify(req?.messages ?? []).includes(words);
const fields = (e: RealtimeEvent) => e as unknown as { type: string; threadId?: string | null; runId?: string };

/** `numbers` takes a while; `during` runs while it works, after the line went out. */
function numbersTool(during: () => Promise<unknown> = async () => {}): ToolSource {
  return {
    name: "numbers",
    tools: async () => [
      {
        name: "numbers",
        description: "Pulls the month's numbers.",
        scope: "",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        async execute() {
          await during();
          return { content: "42 novas, 3 canceladas" };
        },
      },
    ],
  };
}

/** The model: its line and the work first, then the answer. */
const lineThenAnswer = (during?: () => Promise<unknown>) =>
  setup({
    sayNow: true,
    toolSources: [numbersTool(during)],
    // Each run calls the model twice.
    reply: (_req, call) =>
      call % 2 === 1
        ? {
            chunks: [],
            toolUses: [
              { id: "toolu_say", name: SAY_NOW_TOOL, input: { text: LINE } },
              { id: "toolu_numbers", name: "numbers", input: {} },
            ],
          }
        : { chunks: [ANSWER] },
  });

test("switch off: its line and its answer both stay in the channel, and no thread opens", async () => {
  f = await lineThenAnswer();
  const events = f.listen(f.general.id);
  const asking = await say("@dev puxa os números do mês");
  await drainOutbox(f.db, f.handlers);

  expect((await posts()).map((m) => [m.body, m.threadId])).toEqual([
    [LINE, null],
    [ANSWER, null],
  ]);
  const [run] = await runs();
  expect(run).toMatchObject({ status: "done", threadRootId: asking.id, replyInThread: false });
  expect(await f.db.select().from(schema.threads)).toEqual([]);
  const live = events.map(fields).filter((e) => e.runId === run?.id);
  expect(live.filter((e) => e.threadId !== null && e.threadId !== undefined)).toEqual([]);
});

test("switch on: the answer goes under the message that asked, and that thread closes itself when done", async () => {
  f = await lineThenAnswer();
  await updateChannel(f.db, f.owner.id, f.org.id, f.general.id, { replyInThreads: true });
  const events = f.listen(f.general.id);
  const asking = await say("@dev puxa os números do mês");
  await drainOutbox(f.db, f.handlers);

  expect((await posts()).map((m) => [m.body, m.threadId])).toEqual([
    [LINE, asking.id],
    [ANSWER, asking.id],
  ]);
  expect(await threadOf(asking.id)).toMatchObject({ state: "closed", closedBy: null });
  expect(events.map(fields).some((e) => e.type === "thread.updated" && e.threadId === asking.id)).toBe(true);
  // Anyone's reply reopens it: here the asker's.
  await say("valeu", f.general.id, asking.id);
  expect(await threadOf(asking.id)).toMatchObject({ state: "open", closedAt: null });
});

test("nothing waiting is what closes it: another run at work in the thread keeps it open", async () => {
  f = await lineThenAnswer();
  await updateChannel(f.db, f.owner.id, f.org.id, f.general.id, { replyInThreads: true });
  const line = await say("@dev puxa os números do mês");
  await drainOutbox(f.db, f.handlers);
  const [run] = await runs();
  const answer = (await posts()).at(-1);
  if (!run || !answer) throw new Error("no run, or no answer");
  await f.db
    .update(schema.threads)
    .set({ state: "open", closedAt: null })
    .where(eq(schema.threads.rootMessageId, line.id));
  const [other] = await f.db
    .insert(schema.agentRuns)
    .values({
      orgId: f.org.id,
      agentId: f.agent.id,
      channelId: f.general.id,
      threadRootId: line.id,
      triggerMessageId: answer.id,
      trigger: run.trigger,
      hop: run.hop,
    })
    .returning();
  expect(await closeDoneTurnThread(f.db, undefined, run.id)).toBeNull();
  await f.db.delete(schema.agentRuns).where(eq(schema.agentRuns.id, other?.id as string));
  expect(await closeDoneTurnThread(f.db, undefined, run.id)).toEqual({ channelId: f.general.id, threadId: line.id });
});

test("while it works, the asker's next message in the channel reaches it, and the answer to both is in the channel", async () => {
  let followUp = "";
  f = await lineThenAnswer(async () => {
    followUp = (await say("e compara com outubro")).id;
  });
  await say("@dev puxa os números do mês");
  await drainOutbox(f.db, f.handlers);

  const [run, ...others] = await runs();
  expect(others).toEqual([]);
  expect(followUp).not.toBe("");
  expect(asked(f.provider.calls[1]?.request, "e compara com outubro")).toBe(true);
  // What they sent meanwhile opens a turn of its own: its answer is its first message in the channel.
  expect(run?.threadRootId).toBe(run?.triggerMessageId as string);
  expect((await posts()).at(-1)).toMatchObject({ body: ANSWER, threadId: null });
});

test("one message, its answer: it stays in the channel and the run ends answering there", async () => {
  f = await setup({ reply: () => ({ chunks: [ANSWER] }) });
  const asking = await say("@dev puxa os números do mês");
  await drainOutbox(f.db, f.handlers);

  expect((await posts()).map((m) => [m.body, m.threadId])).toEqual([[ANSWER, null]]);
  const [run] = await runs();
  expect(run).toMatchObject({ status: "done", threadRootId: asking.id, replyInThread: false });
});

test("a follow-up from the same person to the agent that just answered is answered inline too", async () => {
  f = await setup({ reply: () => ({ chunks: [ANSWER] }) });
  await say("@dev puxa os números do mês");
  await drainOutbox(f.db, f.handlers);
  const followUp = await say("e de outubro?");
  // The router brings the agent that just answered back in.
  const [message] = await f.db.select().from(schema.messages).where(eq(schema.messages.id, followUp.id));
  if (!message) throw new Error("no follow-up");
  await f.db.transaction((tx) => createAgentRuns(tx, message, [f.agent.id], "router"));
  await drainOutbox(f.db, f.handlers);
  expect((await posts()).map((m) => m.threadId)).toEqual([null, null]);
  expect((await f.db.select().from(schema.threads)).map((t) => t.state)).toEqual([]);
});

test("in a DM and inside a thread, everything stays where it was asked", async () => {
  f = await lineThenAnswer();
  const dm = await openDm(f.db, f.owner.id, f.org.id, { agentId: f.agent.id });
  await say("puxa os números do mês", dm.id);
  await drainOutbox(f.db, f.handlers);
  expect((await posts()).map((m) => [m.channelId, m.threadId])).toEqual([
    [dm.id, null],
    [dm.id, null],
  ]);

  const root = await say("fechamento de novembro");
  await say("@dev puxa os números do mês", f.general.id, root.id);
  await drainOutbox(f.db, f.handlers);
  expect((await posts()).slice(2).map((m) => [m.body, m.threadId])).toEqual([
    [LINE, root.id],
    [ANSWER, root.id],
  ]);
  // A thread a person started stays as it is when the run there ends.
  expect((await threadOf(root.id))?.state ?? "open").toBe("open");
});

test("move_here takes a run that posted its line to another channel's top level", async () => {
  f = await setup({
    sayNow: true,
    chatTools: true,
    reply: (_req, call) =>
      call === 1
        ? {
            chunks: [],
            toolUses: [
              { id: "toolu_say", name: SAY_NOW_TOOL, input: { text: LINE } },
              {
                id: "toolu_move",
                name: "post_message",
                input: { channel: "financeiro", text: "Sigo aqui.", move_here: true },
              },
            ],
          }
        : { chunks: [ANSWER] },
  });
  const finance = await createChannel(f.db, f.owner.id, f.org.id, { name: "financeiro", visibility: "public" });
  await addChannelMember(f.db, f.owner.id, f.org.id, finance.id, { agentId: f.agent.id });
  await say("@dev puxa os números no #financeiro");
  await drainOutbox(f.db, f.handlers);

  const moved = (await f.db.select().from(schema.agentRunSteps)).find(
    (s) => s.kind === "tool_result" && s.data.name === "post_message",
  );
  expect(moved?.data.isError).toBeFalsy();
  const [run] = await runs();
  expect(run).toMatchObject({ channelId: finance.id, replyInThread: false });
  expect((await posts()).filter((m) => m.channelId === finance.id).map((m) => [m.body, m.threadId])).toEqual([
    ["Sigo aqui.", null],
    [ANSWER, null],
  ]);
});

test("switch off: its own words stay in the channel, one after the other", async () => {
  const NEXT = "Achei os números; vou comparar com outubro.";
  f = await setup({
    judge: (kind, _id, state) =>
      kind === "follow_through"
        ? String(state.reply).toLowerCase().includes("vou ")
          ? "continue"
          : "done"
        : undefined,
    reply: (_req, call) => ({ chunks: [call === 1 ? LINE : call === 2 ? NEXT : ANSWER] }),
  });
  await say("@dev puxa os números do mês");
  await drainOutbox(f.db, f.handlers);

  expect((await posts()).map((m) => [m.body, m.threadId])).toEqual([
    [LINE, null],
    [NEXT, null],
    [ANSWER, null],
  ]);
  expect(await f.db.select().from(schema.threads)).toEqual([]);
});
