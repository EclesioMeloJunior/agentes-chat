import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { channelTopic, createFakeVoiceService, type FakeVoiceService, type RealtimeEvent } from "@agenteschat/adapters";
import { and, eq, schema } from "@agenteschat/db";
import {
  applyVoiceEvents,
  CALL_ASK_GUIDANCE,
  type CallsEngine,
  callScreenIdle,
  callScreenInUse,
  createCallVoiceToolSource,
  createChannel,
  createJobHandlers,
  drainOutbox,
  endCall,
  forgetVoiceConfig,
  insertMessage,
  inviteAgent,
  runAuthorityById,
  sayRunAnswer,
  spokenPart,
  spokenRunEnded,
  startOrJoinCall,
  type ToolContext,
  voiceHandoff,
} from "../src";
import { saidWhole, voiceChat } from "../src/calls/bridge";
import { isAgentOnlyNotice } from "../src/notices";
import { activeRunsIn } from "../src/recovery";
import { sayNowApplies } from "../src/say-now";
import { type Fixture, setup } from "./fixtures";

let f: Fixture;
let voice: FakeVoiceService;
let calls: CallsEngine;

beforeAll(async () => {
  // Work asked out loud for "which month" asks back on a card; anything else is answered.
  f = await setup({
    askUser: true,
    reply: (req) =>
      JSON.stringify(req.messages.at(-1)?.content).includes("which month")
        ? {
            chunks: [],
            toolUses: [
              {
                name: "ask_user",
                input: {
                  why: "The figures differ a lot by month, and they didn't say which one they mean.",
                  question: "Which month, March or April?",
                },
              },
            ],
          }
        : JSON.stringify(req.messages.at(-1)?.content).includes("send me the link")
          ? { chunks: ["It's in the chat now.\n\nhttps://example.com/report"] }
          : { chunks: ["Sure."] },
  });
});
afterAll(() => f.close());

beforeEach(() => {
  forgetVoiceConfig();
  voice = createFakeVoiceService();
  calls = {
    db: f.db,
    pubsub: f.pubsub,
    voice,
    gateway: f.gateway,
    replyModel: async () => f.agent.model,
    recapModel: async () => f.agent.model,
  };
});

/** A live call with the agent in it, in a channel that answers in threads. */
async function callWithAgent(name: string) {
  const room = await createChannel(f.db, f.owner.id, f.org.id, { name, visibility: "public" }, { pubsub: f.pubsub });
  await f.db.update(schema.channels).set({ replyInThreads: true }).where(eq(schema.channels.id, room.id));
  await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: room.id, agentId: f.agent.id });
  const { call } = await startOrJoinCall(calls, f.owner.id, f.org.id, room.id);
  await inviteAgent(calls, f.owner.id, f.org.id, call.id, f.agent.id);
  await applyVoiceEvents(calls, [
    { id: `${name}-in`, type: "agent_state", callId: call.id, agentId: f.agent.id, state: "joined", voice: "on" },
  ]);
  return { room, call };
}

test("work asked out loud wakes the agent's own run for who said it, and nothing is posted as them", async () => {
  const { room, call } = await callWithAgent("asks-run");
  await applyVoiceEvents(calls, [
    {
      id: "u1",
      type: "utterances",
      callId: call.id,
      items: [
        { speaker: `u:${f.owner.id}`, startMs: 61_000, endMs: 63_000, text: "Did the deploy go out?", lang: "en" },
      ],
    },
  ]);
  const { messageId } = await voiceHandoff(calls, {
    callId: call.id,
    agentId: f.agent.id,
    speaker: `u:${f.owner.id}`,
    text: "And what is our MRR now?",
    task: "Look up the current MRR",
  });
  const [m] = await f.db.select().from(schema.messages).where(eq(schema.messages.id, messageId));
  expect(m?.authorType).toBe("agent");
  expect(m?.authorAgentId).toBe(f.agent.id);
  expect(m?.authorUserId).toBeNull();
  expect(isAgentOnlyNotice(m?.meta as Record<string, unknown>)).toBe(true);
  const notice = (m?.meta as { notice: { kind: string; text: string; refs: Record<string, string> } } | undefined)
    ?.notice;
  if (!notice) throw new Error("no notice");
  expect(notice.kind).toBe("call_ask");
  expect(notice.refs).toMatchObject({ personId: f.owner.id, callId: call.id, words: "And what is our MRR now?" });
  expect(notice.text).toContain('asked you this out loud just now: "And what is our MRR now?"');
  expect(notice.text).toContain("What to do: Look up the current MRR");
  expect(notice.text).toContain("[1:01] ");
  expect(notice.text).toContain(": Did the deploy go out?");
  expect(notice.text).toContain(CALL_ASK_GUIDANCE);
  // In a call the agent works as it would anywhere: only posting elsewhere waits for someone to ask.
  expect(CALL_ASK_GUIDANCE).toContain("Don't post in other conversations unless they asked for that.");
  expect(CALL_ASK_GUIDANCE).not.toMatch(/memories|tasks|message people/);
  // Nobody's words are posted in their name.
  const people = await f.db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.channelId, room.id), eq(schema.messages.authorType, "person")));
  expect(people).toHaveLength(0);
  const runs = await f.db.select().from(schema.agentRuns).where(eq(schema.agentRuns.triggerMessageId, messageId));
  expect(runs).toHaveLength(1);
  // Its answer goes in the conversation people see, not in a thread under a line they don't.
  expect(runs[0]?.replyInThread).toBe(false);
  expect(await runAuthorityById(f.db, f.org.id, runs[0]?.id as string)).toMatchObject({
    kind: "person",
    personId: f.owner.id,
  });
  await endCall(calls, call.id, "empty");
});

test("the run's brief carries the call's words, not hands going up and down, and a cut line says so", async () => {
  const { call } = await callWithAgent("asks-hands");
  const me = `u:${f.owner.id}`;
  const hands = Array.from({ length: 14 }, (_, i) => ({
    speaker: me,
    startMs: 10_000 + i * 1000,
    endMs: 10_000 + i * 1000,
    text: "",
    lang: null,
    mark: i % 2 ? ("hand_down" as const) : ("hand" as const),
  }));
  await applyVoiceEvents(calls, [
    {
      id: "h1",
      type: "utterances",
      callId: call.id,
      items: [
        { speaker: me, startMs: 5_000, endMs: 6_000, text: "Check the invoice totals.", lang: "en" },
        { speaker: `a:${f.agent.id}`, startMs: 7_000, endMs: 8_000, text: "On it, the March", lang: "en", mark: "cut" },
        ...hands,
      ],
    },
  ]);
  const { messageId } = await voiceHandoff(calls, {
    callId: call.id,
    agentId: f.agent.id,
    speaker: me,
    text: "And April?",
  });
  const [m] = await f.db.select().from(schema.messages).where(eq(schema.messages.id, messageId));
  const text = (m?.meta as { notice?: { text: string } } | undefined)?.notice?.text ?? "";
  expect(text).toContain(": Check the invoice totals.");
  expect(text).toContain(": On it, the March [cut off]");
  expect(text).not.toMatch(/: \n|: $/m);
  await endCall(calls, call.id, "empty");
});

test("its answer is spoken in the agent's voice now; a run that stops short only ends the work", async () => {
  const { call } = await callWithAgent("asks-say");
  const { messageId } = await voiceHandoff(calls, {
    callId: call.id,
    agentId: f.agent.id,
    speaker: `u:${f.owner.id}`,
    text: "What is our MRR?",
  });
  const [run] = await f.db.select().from(schema.agentRuns).where(eq(schema.agentRuns.triggerMessageId, messageId));
  if (!run) throw new Error("no run");
  expect(await spokenRunEnded(f.db, run)).toBe(true);
  expect(await spokenRunEnded(f.db, run, "failed")).toBe(true);
  const jobs = await f.db.select().from(schema.outbox).where(eq(schema.outbox.kind, "call.say"));
  expect(jobs.map((j) => j.dedupeKey)).toEqual(
    expect.arrayContaining([`call.say:${run.id}`, `call.say:${run.id}:failed`]),
  );
  // Another agent's run, or one a person's message woke, says nothing in the call.
  expect(await spokenRunEnded(f.db, { ...run, agentId: crypto.randomUUID() })).toBe(false);
  await f.db.update(schema.agents).set({ voiceId: "v2" }).where(eq(schema.agents.id, f.agent.id));
  await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: call.channelId,
    author: { type: "agent", agentId: f.agent.id, runId: run.id, hop: 1 },
    body: "It's about four thousand dollars a month, up 5% from last month. The details are in the chat.\n\n- **March:** 3,800\n- **April:** 4,000\n\nhttps://example.com/mrr",
  });
  await sayRunAnswer(calls, { callId: call.id, agentId: f.agent.id, runId: run.id });
  expect(voice.said.at(-1)).toEqual({
    callId: call.id,
    agentId: f.agent.id,
    text: "It's about four thousand dollars a month, up 5% from last month. The details are in the chat.",
    voiceId: "v2",
  });
  await sayRunAnswer(calls, { callId: call.id, agentId: f.agent.id, runId: run.id, status: "canceled" });
  expect(voice.said.at(-1)).toMatchObject({ text: "", voiceId: "v2" });
  await endCall(calls, call.id, "empty");
});

test("a run that stops on a person or fails says so in the call, in the language of who asked", async () => {
  const { call } = await callWithAgent("asks-stops");
  const { messageId } = await voiceHandoff(calls, {
    callId: call.id,
    agentId: f.agent.id,
    speaker: `u:${f.owner.id}`,
    text: "Deploy it",
  });
  const [run] = await f.db.select().from(schema.agentRuns).where(eq(schema.agentRuns.triggerMessageId, messageId));
  if (!run) throw new Error("no run");
  // Each pause is told once, and the job knows who asked.
  expect(await spokenRunEnded(f.db, run, "waiting_approval", "t1")).toBe(true);
  expect(await spokenRunEnded(f.db, run, "waiting_approval", "t2")).toBe(true);
  const jobs = await f.db.select().from(schema.outbox).where(eq(schema.outbox.kind, "call.say"));
  const mine = jobs.filter((j) => j.payload.runId === run.id);
  expect(mine.map((j) => j.dedupeKey).sort()).toEqual([
    `call.say:${run.id}:waiting_approval:t1`,
    `call.say:${run.id}:waiting_approval:t2`,
  ]);
  expect(mine[0]?.payload).toMatchObject({ status: "waiting_approval", personId: f.owner.id });
  const say = async (status: "waiting_approval" | "waiting_input" | "failed", personId?: string) => {
    await sayRunAnswer(calls, { callId: call.id, agentId: f.agent.id, runId: run.id, status, personId });
    return voice.said.at(-1)?.text;
  };
  expect(await say("waiting_approval")).toBe("I need your OK in the chat before I go on.");
  expect(await say("waiting_input")).toBe("I need something from you in the chat before I go on.");
  expect(await say("failed")).toBe("I couldn't finish that. Ask me again in a moment.");
  await f.db.update(schema.users).set({ locale: "pt-BR" }).where(eq(schema.users.id, f.owner.id));
  try {
    expect(await say("waiting_approval", f.owner.id)).toBe("Preciso do seu OK no chat para continuar.");
  } finally {
    await f.db.update(schema.users).set({ locale: null }).where(eq(schema.users.id, f.owner.id));
  }
  await endCall(calls, call.id, "empty");
});

test("a run that asks back on a card says its question in the call, and the agent stops working there", async () => {
  const { call } = await callWithAgent("asks-question");
  const handlers = createJobHandlers({ ...f.jobDeps, calls });
  await voiceHandoff(calls, {
    callId: call.id,
    agentId: f.agent.id,
    speaker: `u:${f.owner.id}`,
    text: "What was our MRR, which month was it?",
    task: "Look up the MRR for which month they mean",
  });
  await drainOutbox(f.db, handlers);
  const q = await f.db.select().from(schema.agentQuestions).where(eq(schema.agentQuestions.agentId, f.agent.id));
  expect(q.at(-1)?.status).toBe("open");
  expect(voice.said.at(-1)).toMatchObject({
    callId: call.id,
    agentId: f.agent.id,
    text: "Which month, March or April? You can answer in the chat.",
  });
  await endCall(calls, call.id, "empty");
});

test("what is said out loud: the lines before a list, without bare links; a list alone is said as it is", () => {
  expect(spokenPart("Done, see https://example.com/x for it.\n\nMore here.", {})).toBe("Done, see for it. More here.");
  expect(spokenPart("# Report\n\nAll good.", {})).toBe("Report All good.");
  expect(spokenPart("- one\n- two", {})).toBe("one two");
});

test("an agent in a call changes its own voice when asked, kept as chosen", async () => {
  const { room, call } = await callWithAgent("asks-voice");
  const source = createCallVoiceToolSource(voice);
  const ctx = { db: f.db, orgId: f.org.id, agentId: f.agent.id, channelId: room.id, runId: "" } as ToolContext;
  const [tool] = await source.tools(ctx);
  if (!tool) throw new Error("not listed in the call");
  await f.db.update(schema.agents).set({ voiceId: "v1", voiceSource: "auto" }).where(eq(schema.agents.id, f.agent.id));
  const voiceOf = async () =>
    (await f.db.select().from(schema.agents).where(eq(schema.agents.id, f.agent.id)))[0] as {
      voiceId: string | null;
      voiceSource: string | null;
    };
  const masculine = await tool.execute({ like: "masculine" }, ctx);
  expect(masculine.isError).toBeFalsy();
  expect(await voiceOf()).toMatchObject({ voiceId: "v2", voiceSource: "chosen" });
  // No other voice of that kind: it says so instead of picking a wrong one.
  expect((await tool.execute({ like: "masculine" }, ctx)).isError).toBe(true);
  await tool.execute({ like: "bright" }, ctx);
  expect((await voiceOf()).voiceId).toBe("v3");
  // "Another one": any voice but its own.
  await tool.execute({ like: "other" }, ctx);
  expect((await voiceOf()).voiceId).not.toBe("v3");
  await endCall(calls, call.id, "empty");
  // Not in a live call here: not listed.
  expect(await source.tools(ctx)).toHaveLength(0);
});

test("the agent's tile shows its computer while its work for the call uses it, and leaves a minute after", async () => {
  const { room, call } = await callWithAgent("asks-screen");
  const { messageId } = await voiceHandoff(calls, {
    callId: call.id,
    agentId: f.agent.id,
    speaker: `u:${f.owner.id}`,
    text: "Open the dashboard for us",
  });
  const [run] = await f.db.select().from(schema.agentRuns).where(eq(schema.agentRuns.triggerMessageId, messageId));
  if (!run) throw new Error("no run");
  const ctx = { db: f.db, orgId: f.org.id, agentId: f.agent.id, runId: run.id, triggerMessageId: messageId };
  // A browser that runs out of sight (not on its desktop) can't show on the tile: nothing turns on.
  await callScreenInUse(voice, ctx, "browser_open");
  expect(voice.shared).toEqual([]);
  // Its desktop at work for the call: the tile shows it, once per run.
  await callScreenInUse(voice, { ...ctx, runId: `${run.id}-2` }, "desktop_click");
  await callScreenInUse(voice, { ...ctx, runId: `${run.id}-2` }, "desktop_type");
  expect(voice.shared).toEqual([{ callId: call.id, agentId: f.agent.id, on: true }]);
  // Work a person's chat message woke (no call ask) never touches the tile.
  const chat = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: room.id,
    author: { type: "person", userId: f.owner.id },
    body: "hello",
  });
  await callScreenInUse(voice, { ...ctx, runId: crypto.randomUUID(), triggerMessageId: chat.id }, "desktop_click");
  expect(voice.shared).toHaveLength(1);
  // Its work ends: the screen leaves the tile a minute later, by a job.
  await sayRunAnswer(calls, { callId: call.id, agentId: f.agent.id, runId: run.id });
  const [off] = await f.db
    .select()
    .from(schema.outbox)
    .where(eq(schema.outbox.dedupeKey, `call.screen_off:${run.id}`));
  expect(off?.kind).toBe("call.screen_off");
  expect((off?.nextAttemptAt.getTime() ?? 0) - Date.now()).toBeGreaterThan(50_000);
  // Other work of its for the call still running keeps it on; once none runs, off.
  await f.db.update(schema.agentRuns).set({ status: "running" }).where(eq(schema.agentRuns.id, run.id));
  const other = { orgId: f.org.id, callId: call.id, agentId: f.agent.id, runId: crypto.randomUUID() };
  await callScreenIdle(calls, other);
  expect(voice.shared).toHaveLength(1);
  await f.db.update(schema.agentRuns).set({ status: "done" }).where(eq(schema.agentRuns.id, run.id));
  await callScreenIdle(calls, other);
  expect(voice.shared.at(-1)).toEqual({ callId: call.id, agentId: f.agent.id, on: false });
  // An answer said whole, and one the call fails to say, still take the screen off.
  const offFor = async (runId: string) =>
    (
      await f.db
        .select()
        .from(schema.outbox)
        .where(eq(schema.outbox.dedupeKey, `call.screen_off:${runId}`))
    )[0]?.kind;
  const whole = crypto.randomUUID();
  await sayRunAnswer(calls, { callId: call.id, agentId: f.agent.id, runId: whole, text: "Sure." });
  expect(await offFor(whole)).toBe("call.screen_off");
  const unsaid = crypto.randomUUID();
  voice.say = async () => {
    throw new Error("voice service down");
  };
  await expect(sayRunAnswer(calls, { callId: call.id, agentId: f.agent.id, runId: unsaid })).rejects.toThrow();
  expect(await offFor(unsaid)).toBe("call.screen_off");
  await endCall(calls, call.id, "empty");
});

test("an agent in a call stops sharing its screen when asked, and can't show one that runs out of sight", async () => {
  const { room, call } = await callWithAgent("asks-share");
  const ctx = { db: f.db, orgId: f.org.id, agentId: f.agent.id, channelId: room.id, runId: "" } as ToolContext;
  const share = (await createCallVoiceToolSource(voice).tools(ctx)).find((t) => t.name === "share_call_screen");
  if (!share) throw new Error("not listed in the call");
  expect((await share.execute({ show: false }, ctx)).isError).toBeFalsy();
  expect(voice.shared.at(-1)).toEqual({ callId: call.id, agentId: f.agent.id, on: false });
  // No browser on its desktop here: it says so instead of a tile that shows nothing.
  const on = await share.execute({ show: true }, ctx);
  expect(on.isError).toBe(true);
  expect(voice.shared).toHaveLength(1);
  await endCall(calls, call.id, "empty");
});

/** Agent messages in the call's conversation other than notices: what people read in its chat. */
const chatOf = async (channelId: string) =>
  (
    await f.db
      .select()
      .from(schema.messages)
      .where(and(eq(schema.messages.channelId, channelId), eq(schema.messages.authorType, "agent")))
  ).filter((m) => !m.meta.notice);

test("an answer said whole stays out of the call's chat: the call says it, and posts it only if it can't", async () => {
  const { room, call } = await callWithAgent("asks-quiet");
  const handlers = createJobHandlers({ ...f.jobDeps, calls });
  const events: RealtimeEvent[] = [];
  f.pubsub.subscribe(channelTopic(room.id), (e) => events.push(e));
  const { messageId } = await voiceHandoff(calls, {
    callId: call.id,
    agentId: f.agent.id,
    speaker: `u:${f.owner.id}`,
    text: "Can you check the build?",
  });
  expect(events.find((e) => e.type === "agent.thinking")).toMatchObject({ background: true });
  const [run] = await f.db.select().from(schema.agentRuns).where(eq(schema.agentRuns.triggerMessageId, messageId));
  if (!run) throw new Error("no run");
  // Its work shows on the call's tile, never as a working row in the conversation, nor as a line on the way there.
  expect((await activeRunsIn(f.db, f.org.id, room.id)).find((r) => r.runId === run.id)?.background).toBe(true);
  expect(await sayNowApplies(f.db, run)).toBe(false);
  await drainOutbox(f.db, handlers);
  // The run's own "thinking" says so too: a device that missed the delivery's event makes no row from it.
  const thinking = events.filter((e) => e.type === "agent.thinking");
  expect(thinking.length).toBeGreaterThan(1);
  for (const e of thinking) expect(e).toMatchObject({ background: true });
  expect(await chatOf(room.id)).toEqual([]);
  expect(voice.said.at(-1)).toMatchObject({ callId: call.id, agentId: f.agent.id, text: "Sure.", unposted: true });
  // The job ran after the agent left: its answer is posted where it was asked, as the run's.
  await f.db
    .update(schema.callParticipants)
    .set({ state: "left" })
    .where(and(eq(schema.callParticipants.callId, call.id), eq(schema.callParticipants.agentId, f.agent.id)));
  const said = voice.said.length;
  await sayRunAnswer(calls, { callId: call.id, agentId: f.agent.id, runId: run.id, text: "Sure." });
  expect(voice.said).toHaveLength(said);
  expect((await chatOf(room.id)).map((m) => [m.body, m.agentRunId])).toEqual([["Sure.", run.id]]);
  await endCall(calls, call.id, "empty");
  // The voice service posts one it didn't say as the agent leaves or the call ends: still taken.
  await voiceChat(calls, { callId: call.id, agentId: f.agent.id, text: "The build is green." });
  expect((await chatOf(room.id)).map((m) => m.body)).toContain("The build is green.");
});

test("an answer with a link goes to the chat, its spoken lines to the call; a call that ended gets it all posted", async () => {
  const { room, call } = await callWithAgent("asks-link");
  const handlers = createJobHandlers({ ...f.jobDeps, calls });
  await voiceHandoff(calls, {
    callId: call.id,
    agentId: f.agent.id,
    speaker: `u:${f.owner.id}`,
    text: "Please send me the link to the report",
  });
  await drainOutbox(f.db, handlers);
  expect((await chatOf(room.id)).map((m) => m.body)).toEqual(["It's in the chat now.\n\nhttps://example.com/report"]);
  expect(voice.said.at(-1)).toMatchObject({ callId: call.id, agentId: f.agent.id, text: "It's in the chat now." });
  expect(voice.said.at(-1)?.unposted).toBeUndefined();

  const later = await callWithAgent("asks-ended");
  await voiceHandoff(calls, {
    callId: later.call.id,
    agentId: f.agent.id,
    speaker: `u:${f.owner.id}`,
    text: "Can you check the build?",
  });
  await endCall(calls, later.call.id, "empty");
  await drainOutbox(f.db, handlers);
  expect((await chatOf(later.room.id)).map((m) => m.body)).toEqual(["Sure."]);
  await endCall(calls, call.id, "empty");
});

test("said whole: plain lines only, nothing confidential", () => {
  expect(saidWhole("Sure, it's done.", {})).toBe(true);
  expect(saidWhole("It's done.\n\nThe build took four minutes.", {})).toBe(true);
  expect(saidWhole("It's done.\n\n- build: ok\n- tests: ok", {})).toBe(false);
  expect(saidWhole("It's done, see https://example.com/build", {})).toBe(false);
  expect(saidWhole("It's done.", { confidential: true })).toBe(false);
});
