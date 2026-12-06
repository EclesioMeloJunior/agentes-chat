import { afterEach, expect, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import { createChannel, explainTools, insertMessage, type ToolContext } from "../src";
import { addMember, type Fixture, setup } from "./fixtures";

let f: Fixture;
afterEach(() => f?.close());

const tools = () => {
  const [agent, routine] = explainTools({ ai: { gateway: f.gateway } });
  if (!agent || !routine) throw new Error("no tools");
  return { agent, routine };
};

/** A call made for the person who wrote `messageId`. */
const asked = (messageId: string) =>
  ({ db: f.db, orgId: f.org.id, runId: null, triggerMessageId: messageId }) as unknown as ToolContext;

const said = async (userId: string, body: string) =>
  (
    await insertMessage(f.db, {
      orgId: f.org.id,
      channelId: f.general.id,
      author: { type: "person", userId },
      body,
    })
  ).id;

test("explain_agent tells an agent's state with a way out for each problem, within the person's reach", async () => {
  f = await setup();
  const bia = await addMember(f.db, f.org.id, "member", "bia");
  await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: f.general.id, userId: bia.id });
  await f.db
    .update(schema.channelMembers)
    .set({ autoReply: false })
    .where(eq(schema.channelMembers.agentId, f.agent.id));
  const board = await createChannel(f.db, f.owner.id, f.org.id, { name: "diretoria", visibility: "private" });
  await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: board.id, agentId: f.agent.id });
  await f.db.update(schema.agents).set({ monthlyBudgetNanoUsd: 1_000 }).where(eq(schema.agents.id, f.agent.id));
  await f.db
    .insert(schema.agentBudgetPeriods)
    .values({
      orgId: f.org.id,
      agentId: f.agent.id,
      periodStart: new Date().toISOString().slice(0, 7).concat("-01"),
      spentNanoUsd: 2_000,
    })
    .onConflictDoUpdate({
      target: [schema.agentBudgetPeriods.agentId, schema.agentBudgetPeriods.periodStart],
      set: { spentNanoUsd: 2_000 },
    });
  const trigger = await said(bia.id, "o que houve com o agente?");
  await f.db.insert(schema.agentRuns).values({
    orgId: f.org.id,
    agentId: f.agent.id,
    channelId: f.general.id,
    threadRootId: trigger,
    triggerMessageId: trigger,
    trigger: "mention",
    hop: 0,
    status: "failed",
    error: "budget_exceeded",
  });
  await f.db.insert(schema.routines).values({
    orgId: f.org.id,
    agentId: f.agent.id,
    name: "Resumo de vendas",
    prompt: "Resuma as vendas",
    target: { type: "channel", channelId: f.general.id },
    triggerType: "schedule",
    cron: "0 9 * * *",
    active: false,
    pausedReason: "creator_no_access",
    createdByUserId: bia.id,
  });

  const out = await tools().agent.execute({ agent: `@${f.agent.handle}` }, asked(trigger));
  expect(out.isError).toBeUndefined();
  expect(out.content).toContain(`(@${f.agent.handle})`);
  expect(out.content).toContain("Last failure:");
  expect(out.content).toContain("run.budget_exceeded");
  // A member sees the budget as a share, never money.
  expect(out.content).toContain("Budget: spent this month (200%)");
  expect(out.content).not.toContain("US$");
  expect(out.content).toContain('#general (only when mentioned. Way out: turn on "On its own"');
  expect(out.content).not.toContain("diretoria");
  expect(out.content).toContain('Routine "Resumo de vendas": paused, The routine\'s creator can no longer post');
  expect(out.content).toContain("take it over");
  expect(out.content).not.toContain("Resuma as vendas");

  // The owner sees money; a routine's run (nobody behind it) and an unknown agent get nothing.
  const own = await tools().agent.execute({ agent: f.agent.handle }, asked(await said(f.owner.id, "e o agente?")));
  expect(own.content).toContain("US$ 0.00 of US$ 0.00");
  const report = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: f.general.id,
    author: { type: "agent", agentId: f.agent.id, runId: null, hop: 1, stretchId: null },
    body: "Relatório pronto.",
  });
  expect((await tools().agent.execute({ agent: f.agent.handle }, asked(report.id))).isError).toBe(true);
  expect((await tools().agent.execute({ agent: "@ninguem" }, asked(trigger))).isError).toBe(true);
});

test("explain_routine tells its pause and how each last firing ended, only to who sees it", async () => {
  f = await setup();
  const bia = await addMember(f.db, f.org.id, "member", "bia");
  const [routine] = await f.db
    .insert(schema.routines)
    .values({
      orgId: f.org.id,
      agentId: f.agent.id,
      name: "Resumo de vendas",
      prompt: "Resuma as vendas",
      target: { type: "channel", channelId: f.general.id },
      triggerType: "schedule",
      cron: "0 9 * * *",
      active: false,
      pausedReason: "failing",
      failuresInRow: 5,
      createdByUserId: f.owner.id,
    })
    .returning();
  if (!routine) throw new Error("no routine");
  await f.db.insert(schema.routines).values({
    orgId: f.org.id,
    agentId: f.agent.id,
    name: "Resumo de suporte",
    prompt: "Resuma o suporte",
    target: { type: "dm" },
    triggerType: "schedule",
    cron: "0 18 * * *",
    createdByUserId: f.owner.id,
  });
  await f.db.insert(schema.routineRuns).values([
    {
      orgId: f.org.id,
      routineId: routine.id,
      at: new Date(Date.now() - 2 * 86_400_000),
      trigger: "schedule",
      status: "reported",
      finishedAt: new Date(),
    },
    {
      orgId: f.org.id,
      routineId: routine.id,
      at: new Date(Date.now() - 86_400_000),
      trigger: "schedule",
      status: "failed",
      code: "budget_exceeded",
      finishedAt: new Date(),
    },
  ]);
  const ctx = asked(await said(f.owner.id, "cadê meu resumo?"));

  const out = await tools().routine.execute({ routine: "resumo de vendas" }, ctx);
  expect(out.isError).toBeUndefined();
  expect(out.content).toContain('Routine "Resumo de vendas"');
  expect(out.content).toContain("reports to #general");
  expect(out.content).toContain("Paused: It failed several times in a row.");
  expect(out.content).toContain("failed, the agent's monthly budget ran out. Way out: raise its budget");
  expect(out.content.indexOf("failed,")).toBeLessThan(out.content.indexOf("reported"));
  expect(out.content).not.toContain("Resuma as vendas");

  // A channel the person doesn't read is not named.
  const board = await createChannel(f.db, f.owner.id, f.org.id, { name: "diretoria", visibility: "private" });
  await f.db.insert(schema.routines).values({
    orgId: f.org.id,
    agentId: f.agent.id,
    name: "Fechamento",
    prompt: "Feche o mês",
    target: { type: "channel", channelId: board.id },
    triggerType: "schedule",
    cron: "0 9 1 * *",
    createdByUserId: bia.id,
  });
  const biaAsks = asked(await said(bia.id, "e o fechamento?"));
  const closing = await tools().routine.execute({ routine: "fechamento" }, biaAsks);
  expect(closing.content).toContain("reports to a channel the person who asked doesn't read");
  expect(closing.content).not.toContain("diretoria");

  // Two match a part of the name: it asks which. Someone the agent doesn't answer sees none.
  expect((await tools().routine.execute({ routine: "resumo" }, ctx)).content).toContain("2 routines match");
  await f.db
    .update(schema.agents)
    .set({ audienceMode: "owner", ownerUserId: f.owner.id })
    .where(eq(schema.agents.id, f.agent.id));
  const hers = asked(await said(bia.id, "e o resumo?"));
  expect((await tools().routine.execute({ routine: routine.id }, hers)).isError).toBe(true);
});
