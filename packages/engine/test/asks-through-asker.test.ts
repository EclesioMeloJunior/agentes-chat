import { afterEach, describe, expect, test } from "bun:test";
import { and, eq, schema } from "@agenteschat/db";
import {
  askAgentToImplement,
  asksThroughAsker,
  cardPlace,
  createAskUserToolSource,
  createIssue,
  drainOutbox,
  insertMessage,
  openPersonAgentDm,
  postPauseCards,
  RIGHT_HAND,
  setSurface,
} from "../src";
import { type ContinuationVerdict, decideTurnEnd, type TurnEnd } from "../src/continuation";
import { noticeText } from "../src/notices";
import { type Fixture, setup } from "./fixtures";

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const deps = () => ({ db: f.db, pubsub: f.pubsub });

/** The person asks Lodi in their DM, and Lodi hands @dev a task for them: @dev's run, in the task's conversation. */
async function handOver(byLodi = true, viaSurface = false) {
  const [lodi] = await f.db
    .select()
    .from(schema.agents)
    .where(and(eq(schema.agents.orgId, f.org.id), eq(schema.agents.builtin, RIGHT_HAND)));
  if (!lodi) throw new Error("no right hand");
  const dm = await openPersonAgentDm(f.db, f.org.id, f.owner.id, lodi.id);
  const trigger = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: dm.id,
    author: { type: "person", userId: f.owner.id },
    body: "prepara o relatório do trimestre",
    ...(viaSurface ? { meta: { via: { kind: "surface", linkId: "00000000-0000-4000-8000-000000000001" } } } : {}),
  });
  const [lodiRun] = await f.db
    .insert(schema.agentRuns)
    .values({
      orgId: f.org.id,
      agentId: lodi.id,
      channelId: dm.id,
      threadRootId: trigger.id,
      triggerMessageId: trigger.id,
      trigger: "dm",
      hop: 1,
      status: "done",
    })
    .returning();
  if (!lodiRun) throw new Error("no run");
  const made = await createIssue(deps(), { type: "person", userId: f.owner.id }, f.org.id, { title: "Relatório" });
  await askAgentToImplement(
    deps(),
    f.owner.id,
    f.org.id,
    made.id,
    f.agent.id,
    byLodi ? { agentId: lodi.id, runId: lodiRun.id, hop: 1 } : undefined,
  );
  const [issue] = await f.db.select().from(schema.issues).where(eq(schema.issues.id, made.id));
  const [run] = await f.db
    .select()
    .from(schema.agentRuns)
    .where(
      and(eq(schema.agentRuns.agentId, f.agent.id), eq(schema.agentRuns.channelId, issue?.conversationChannelId ?? "")),
    );
  if (!run) throw new Error("no run in the task's conversation");
  return { lodi, dm, run };
}

async function askUser(run: { id: string; orgId: string; agentId: string; channelId: string; threadRootId: string }) {
  const [tool] = await createAskUserToolSource().tools({} as never);
  if (!tool) throw new Error("no ask_user");
  return tool.execute(
    {
      question: "Qual formato: tabela, gráfico ou texto?",
      choices: ["Tabela", "Gráfico", "Texto"],
    },
    {
      db: f.db,
      orgId: run.orgId,
      agentId: run.agentId,
      runId: run.id,
      channelId: run.channelId,
      threadRootId: run.threadRootId,
      triggerMessageId: run.threadRootId,
    },
  );
}

describe("a task Lodi handed over, in a conversation the person isn't in", () => {
  test("asks through Lodi: ask_user is refused naming it, and says a preference goes on with the recommended one", async () => {
    f = await setup({ rightHand: true });
    const { lodi, run } = await handOver();
    expect(await asksThroughAsker(f.db, run)).toBe(lodi.handle);
    const out = await askUser(run);
    expect(out).toMatchObject({ isError: true });
    expect(out.content).toContain(`@${lodi.handle} handed you this work`);
    expect(out.content).toContain("go on with it");
    expect(out).not.toHaveProperty("waitForAnswer");
  });

  test("asks in place once the person is in the conversation, and never for a task a person handed over", async () => {
    f = await setup({ rightHand: true });
    const { run } = await handOver();
    await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: run.channelId, userId: f.owner.id });
    expect(await asksThroughAsker(f.db, run)).toBeNull();
    expect(await askUser(run)).toHaveProperty("waitForAnswer");

    await f.close();
    f = await setup({ rightHand: true });
    const own = await handOver(false);
    expect(await asksThroughAsker(f.db, own.run)).toBeNull();
  });

  test("its other cards for the person (a location, a key, a Connect card) go where the person asked Lodi", async () => {
    f = await setup({ rightHand: true });
    const { dm, run } = await handOver();
    expect(await cardPlace({ db: f.db, ...run, runId: run.id })).toEqual({ channelId: dm.id, threadId: null });
    const posted = await postPauseCards(f.db, run, {
      approvals: [],
      questions: [
        {
          id: Bun.randomUUIDv7(),
          toolUseId: "toolu_fake_1",
          text: "Onde você está?",
          choices: null,
          requestedForUserId: f.owner.id,
          kind: "location",
        },
      ],
      secretRequestIds: [],
    });
    expect(posted.questions.map((q) => q.channelId)).toEqual([dm.id]);
  });

  test("once the hand-off closed, it is no longer asked through it", async () => {
    f = await setup({ rightHand: true });
    const { run } = await handOver();
    await f.db
      .update(schema.agentConsultations)
      .set({ status: "answered" })
      .where(eq(schema.agentConsultations.targetRunId, run.id));
    expect(await asksThroughAsker(f.db, run)).toBeNull();
  });
});

describe("its run told to ask by the judge", () => {
  afterEach(() => setSurface(null));
  const relay = "Ana, qual formato: tabela (recomendo), gráfico ou texto?";
  const consultReplies = async (channelId: string) =>
    (await f.db.select().from(schema.messages).where(eq(schema.messages.channelId, channelId))).filter(
      (m) => (m.meta.notice as { kind?: string } | undefined)?.kind === "consult_reply",
    );

  async function asked(viaSurface: boolean) {
    f = await setup({
      rightHand: true,
      judge: (kind) => (kind === "follow_through" ? "ask" : undefined),
      reply: () => ({ chunks: [relay] }),
    });
    const handed = await handOver(true, viaSurface);
    await drainOutbox(f.db, f.handlers);
    return handed;
  }

  test("ends with the question as its answer, posted where the person talks with Lodi: no card waits in the task", async () => {
    const { dm, run } = await asked(false);
    const [ended] = await f.db.select().from(schema.agentRuns).where(eq(schema.agentRuns.id, run.id));
    expect(ended?.status).toBe("done");
    expect(await f.db.select().from(schema.agentQuestions)).toEqual([]);
    const [note] = await f.db
      .select()
      .from(schema.agentConsultations)
      .where(eq(schema.agentConsultations.targetRunId, run.id));
    expect(note).toMatchObject({ status: "answered" });
    expect(note?.answer).toContain(relay);
    const home = await f.db.select().from(schema.messages).where(eq(schema.messages.channelId, dm.id));
    expect(home.some((m) => m.authorAgentId === f.agent.id && m.body === relay)).toBe(true);
    // Posted where the person is already: Lodi isn't woken to ask it a second time.
    expect(await consultReplies(dm.id)).toEqual([]);
  });

  test("on the outside chat, which hears only Lodi, Lodi is woken to ask it there", async () => {
    setSurface({ id: "example chat", name: "Example Chat", openUrl: "https://chat.example.com/?t={text}", only: null });
    const { dm } = await asked(true);
    const [notice] = await consultReplies(dm.id);
    const refs = (notice?.meta.notice as { refs?: Record<string, string> } | undefined)?.refs;
    expect(refs).toMatchObject({ wake: "1" });
    expect(refs?.home).toBeUndefined();
    // What Lodi reads on waking: the question, and to ask it itself and hand the answer back.
    const read = noticeText(notice?.meta, true);
    expect(read).toContain(relay);
    expect(read).toContain("ask it yourself, with its choices and the one it recommends, and hand their answer back");
  });
});

describe("its turn end", () => {
  const turn = (verdict: ContinuationVerdict, relayed: boolean): TurnEnd => ({
    state: { count: 0 },
    kind: "conversation",
    relayed,
    executed: 1,
    bound: null,
    quiet: false,
    decided: null,
    unanswered: false,
    unreached: "",
    judged: "Lodi, pergunta pra ela: tabela, gráfico ou texto?",
    mission: false,
    wakesLater: async () => false,
    verdict: async () => verdict,
  });

  test("a need for the person ends the run as its answer to Lodi, never a question card nobody reads", async () => {
    expect(await decideTurnEnd(turn("ask", true))).toMatchObject({ outcome: "done", rule: "ask_elsewhere" });
    expect(await decideTurnEnd(turn("ask", false))).toMatchObject({ outcome: "continue", rule: "ask" });
  });

  test("a key it needs still goes the secure way: its answer is posted to a person", async () => {
    expect(await decideTurnEnd(turn("secret", true))).toMatchObject({ outcome: "continue", rule: "secret" });
  });

  test("the ask nudge says a preference with a recommended choice goes on", async () => {
    const d = await decideTurnEnd(turn("ask", false));
    expect(d.nudge).toContain("A choice of taste or approach where you can recommend one is not a blocker");
  });
});
