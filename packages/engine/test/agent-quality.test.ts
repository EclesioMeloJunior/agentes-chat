import { afterEach, describe, expect, test } from "bun:test";
import { and, eq, schema } from "@agenteschat/db";
import {
  AGENT_QUALITY_JOB,
  actOnTeamWeek,
  agentPerformance,
  enqueueAgentQuality,
  insertMessage,
  measureAgentQuality,
  postTeamWeek,
  type QualityNumbers,
  qualityFlag,
  qualityWeekOf,
  RIGHT_HAND,
  teamWeekCardOf,
} from "../src";
import { type Fixture, setup } from "./fixtures";

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const DAY = 86_400_000;
const WEEK = 7 * DAY;

const week = (over: Partial<QualityNumbers> = {}): QualityNumbers => ({
  runs: 20,
  failed: 1,
  replySeconds: 60,
  approvalsAsked: 4,
  approvalsRefused: 0,
  setbacks: 0,
  redoAsks: 1,
  costNanoUsd: 2_000_000_000,
  tasksClosed: 4,
  ...over,
});

describe("the flag", () => {
  test("nothing while it works as usual, nor without two weeks of work to tell its usual", () => {
    expect(qualityFlag(week(), [week(), week(), week(), week()])).toBeNull();
    const empty = week({ runs: 0, failed: 0, replySeconds: null, approvalsAsked: 0, tasksClosed: 0, redoAsks: 0 });
    expect(qualityFlag(week({ redoAsks: 9 }), [week(), empty, empty, empty])).toBeNull();
  });

  test("redo asks far over its usual ask for a change to its instructions, failures for its settings", () => {
    expect(qualityFlag(week({ redoAsks: 7 }), [week(), week(), week({ redoAsks: 2 }), week()])).toEqual({
      measure: "redo",
      now: 7,
      usual: 1,
      fix: "instructions",
    });
    expect(qualityFlag(week({ failed: 10 }), [week(), week()])).toMatchObject({ measure: "failed", fix: "settings" });
    // Two more than a usual of zero is not worth a line: it takes three.
    expect(qualityFlag(week({ redoAsks: 2 }), [week({ redoAsks: 0 }), week({ redoAsks: 0 })])).toBeNull();
  });

  test("cost per task is flagged only when the amount is worth a line", () => {
    const cheap = week({ costNanoUsd: 40_000_000 });
    expect(qualityFlag(week({ costNanoUsd: 400_000_000 }), [cheap, cheap, cheap])).toBeNull();
    expect(qualityFlag(week({ costNanoUsd: 6_000_000_000 }), [week(), week(), week()])).toMatchObject({
      measure: "cost",
      fix: "settings",
    });
  });

  test("the measure furthest off its usual is the one shown", () => {
    const flag = qualityFlag(week({ redoAsks: 4, failed: 15 }), [week(), week(), week()]);
    expect(flag?.measure).toBe("failed");
  });
});

describe("the weekly pass", () => {
  const lodiOf = async (fx: Fixture) => {
    const [lodi] = await fx.db
      .select()
      .from(schema.agents)
      .where(and(eq(schema.agents.orgId, fx.org.id), eq(schema.agents.builtin, RIGHT_HAND)));
    if (!lodi) throw new Error("no right hand");
    return lodi;
  };

  /** A run of its, then its reply and the person's answer to it in #general. */
  const exchange = async (fx: Fixture, at: Date, answer: string) => {
    await fx.db.insert(schema.agentRuns).values({
      orgId: fx.org.id,
      agentId: fx.agent.id,
      channelId: fx.general.id,
      threadRootId: crypto.randomUUID(),
      triggerMessageId: crypto.randomUUID(),
      trigger: "mention",
      hop: 1,
      status: "done",
      createdAt: at,
      finishedAt: new Date(at.getTime() + 30_000),
    });
    await insertMessage(fx.db, {
      orgId: fx.org.id,
      channelId: fx.general.id,
      author: { type: "agent", agentId: fx.agent.id, runId: null, hop: 1, stretchId: null },
      body: "Here is the post.",
      createdAt: new Date(at.getTime() + 30_000),
    });
    await insertMessage(fx.db, {
      orgId: fx.org.id,
      channelId: fx.general.id,
      author: { type: "person", userId: fx.owner.id },
      body: answer,
      createdAt: new Date(at.getTime() + 60_000),
    });
  };

  test("measures each agent once a week with no model call, and its owner's next card shows the outlier once", async () => {
    f = await setup({ rightHand: true });
    await f.db.update(schema.agents).set({ ownerUserId: f.owner.id }).where(eq(schema.agents.id, f.agent.id));
    const now = new Date();
    const end = new Date(`${qualityWeekOf(now)}T00:00:00Z`);
    // Four usual weeks: five posts each, one sent back. This week: five, four of them sent back.
    for (let w = 0; w < 5; w++)
      for (let i = 0; i < 5; i++) {
        const at = new Date(end.getTime() - w * WEEK - (i + 1) * DAY + 3_600_000);
        const redo = w === 0 ? i < 4 : i === 0;
        await exchange(f, at, redo ? "Refaz esse post, por favor, ficou formal demais" : "Ótimo, obrigado");
      }

    expect(await enqueueAgentQuality(f.db, now)).toBe(1);
    // Queued once: the next tick finds its job.
    expect(await enqueueAgentQuality(f.db, now)).toBe(0);
    const [job] = await f.db.select().from(schema.outbox).where(eq(schema.outbox.kind, AGENT_QUALITY_JOB));
    const flag = await measureAgentQuality(f.db, f.org.id, job?.payload ?? {});
    expect(flag).toEqual({ measure: "redo", now: 4, usual: 1, fix: "instructions" });
    const [kept] = await f.db.select().from(schema.agentQualityWeeks);
    expect(kept).toMatchObject({ agentId: f.agent.id, week: qualityWeekOf(now) });
    expect(kept?.numbers).toMatchObject({ runs: 5, redoAsks: 4, replySeconds: 30 });

    const slot = new Date(now.getTime() + 60_000);
    const id = await postTeamWeek({ db: f.db, pubsub: f.pubsub }, f.org.id, {
      userId: f.owner.id,
      slot: slot.toISOString(),
      period: "day",
    });
    const [m] = await f.db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.id, id as string));
    const card = teamWeekCardOf(m?.meta);
    const row = card?.moreRows?.find((r) => r.kind === "quality");
    expect(row).toEqual({
      id: `quality:${f.agent.id}:${qualityWeekOf(now)}`,
      kind: "quality",
      agentId: f.agent.id,
      measure: "redo",
      now: 4,
      usual: 1,
      fix: "instructions",
    });
    // Never in `rows`: builds from before it would not know the kind.
    expect(card?.rows.some((r) => (r.kind as string) === "quality")).toBe(false);

    // Applied, the person asks the right hand in their DM with it, in their own words.
    await actOnTeamWeek({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, id as string, {
      rowId: row?.id as string,
      text: "Propose a change to its instructions",
    });
    const lodi = await lodiOf(f);
    const asked = await f.db
      .select()
      .from(schema.messages)
      .where(and(eq(schema.messages.channelId, m?.channelId as string), eq(schema.messages.authorUserId, f.owner.id)));
    expect(asked.map((a) => a.body)).toEqual(["Propose a change to its instructions"]);
    expect(lodi.id).toBe(m?.authorAgentId as string);

    // The next day's card does not say it again.
    const next = await postTeamWeek({ db: f.db, pubsub: f.pubsub }, f.org.id, {
      userId: f.owner.id,
      slot: new Date(slot.getTime() + DAY).toISOString(),
      period: "day",
    });
    if (next) {
      const [n] = await f.db.select().from(schema.messages).where(eq(schema.messages.id, next));
      expect(teamWeekCardOf(n?.meta)?.moreRows?.some((r) => r.kind === "quality")).toBe(false);
    }

    // The page's numbers: the last seven days against the usual, the same flag.
    const perf = await agentPerformance(f.db, f.org.id, f.agent.id, end);
    expect(perf.week).toMatchObject({ runs: 5, redoAsks: 4 });
    expect(perf.usual.redo).toBe(1);
    expect(perf.flag?.measure).toBe("redo");
  });
});
