import { afterEach, describe, expect, test } from "bun:test";
import { and, eq, schema } from "@agenteschat/db";
import { systemText } from "@agenteschat/providers";
import { createAgent, getAgent, insertContextItem, liveLodiSwitches, RIGHT_HAND, undoProposal } from "../src";
import { RULE_SPREAD_JOB } from "../src/context/items";
import { decideProposal } from "../src/context/proposals";
import {
  checkedSides,
  checkInstructionConflicts,
  enqueueInstructionConflicts,
  INSTRUCTION_CONFLICTS_JOB,
  type RuleChoiceCard,
  spreadRule,
} from "../src/right-hand-rules";
import { type Fixture, setup } from "./fixtures";

let f: Fixture;
afterEach(() => f?.close());

const RULE = "Never publish anything without the editor's review.";
const isConflictLook = (system: string) => system.includes("You read the instructions of a team's AI agents");
let sides: unknown[] = [];
let looks = 0;

const withRightHand = (wide: number) =>
  setup({
    rightHand: true,
    judge: (kind) => (kind === "rule_spread" ? wide : undefined),
    reply: (req) => {
      if (!isConflictLook(systemText(req.system))) return { chunks: ["ok"] };
      looks++;
      return { chunks: [JSON.stringify({ sides })] };
    },
  });

const lodiMessages = async (fx: Fixture) => {
  const [lodi] = await fx.db
    .select()
    .from(schema.agents)
    .where(and(eq(schema.agents.orgId, fx.org.id), eq(schema.agents.builtin, RIGHT_HAND)));
  return fx.db
    .select()
    .from(schema.messages)
    .where(eq(schema.messages.authorAgentId, lodi?.id ?? ""));
};

const cardOf = (m: { meta: unknown } | undefined) =>
  (m?.meta as { actionCard?: RuleChoiceCard } | undefined)?.actionCard;

const givenRule = (fx: Fixture, content = RULE) =>
  insertContextItem(fx.db, {
    orgId: fx.org.id,
    kind: "rule",
    scopeType: "agent",
    scopeId: fx.agent.id,
    agentId: fx.agent.id,
    content,
    trust: "high",
    createdByKind: "person",
    createdById: fx.owner.id,
  });

/** A second agent of the workspace's own: with the right hand alone beside @dev there is no "all of them". */
const secondAgent = (fx: Fixture) =>
  createAgent(
    fx.db,
    fx.owner.id,
    fx.org.id,
    { name: "Mia", handle: "mia", role: "Writer", instructions: "Write posts." },
    { model: "claude-sonnet-5-5" },
  );

const orgContext = async (fx: Fixture) =>
  (await fx.db.select().from(schema.organizations).where(eq(schema.organizations.id, fx.org.id)))[0]?.context;

describe("a rule given to one agent, for every agent", () => {
  test("it is looked at after a while; when it holds for anyone, its giver gets a card, and Apply to all writes it to the workspace context", async () => {
    f = await withRightHand(0.9);
    const alone = await givenRule(f, "Always sign as the team.");
    await spreadRule(f.jobDeps, f.org.id, alone.id);
    expect(await lodiMessages(f)).toHaveLength(0);
    await secondAgent(f);
    const item = await givenRule(f);
    const job = (await f.db.select().from(schema.outbox).where(eq(schema.outbox.kind, RULE_SPREAD_JOB))).find(
      (j) => (j.payload as { itemId?: string }).itemId === item.id,
    );
    expect(job).toBeDefined();
    expect((job?.nextAttemptAt.getTime() ?? 0) - Date.now()).toBeGreaterThan(10 * 60_000);

    await spreadRule(f.jobDeps, f.org.id, item.id);
    const [message] = await lodiMessages(f);
    const card = cardOf(message);
    expect(message?.meta).toMatchObject({
      bodyCode: "rule_spread",
      bodyParams: { agent: "@dev", rule: RULE, total: 2 },
    });
    expect(card?.forUserId).toBe(f.owner.id);
    expect(card?.choices.map((c) => c.key)).toEqual(["all", "just"]);
    const [id] = card?.proposalIds ?? [];
    expect(card?.choices[0]?.accept).toEqual([id as string]);

    // Twice: one card, one proposal.
    await spreadRule(f.jobDeps, f.org.id, item.id);
    expect(await lodiMessages(f)).toHaveLength(1);
    expect(await f.db.select().from(schema.contextProposals)).toHaveLength(1);

    await decideProposal(f.db, f.owner.id, f.org.id, id as string, "accept");
    expect(await orgContext(f)).toContain(`- ${RULE}`);
    const [kept] = await f.db.select().from(schema.contextItems).where(eq(schema.contextItems.id, item.id));
    expect(kept?.status).toBe("archived");

    await undoProposal({ db: f.db }, f.owner.id, f.org.id, id as string);
    expect(await orgContext(f)).not.toContain(RULE);
    const [back] = await f.db.select().from(schema.contextItems).where(eq(schema.contextItems.id, item.id));
    expect(back?.status).toBe("active");
  });

  test("a rule about the agent's own job gets no card; Just @dev is never offered again", async () => {
    f = await withRightHand(0.1);
    const item = await givenRule(f);
    await spreadRule(f.jobDeps, f.org.id, item.id);
    expect(await lodiMessages(f)).toHaveLength(0);
    expect(await f.db.select().from(schema.contextProposals)).toHaveLength(0);
    await f.close();

    f = await withRightHand(0.9);
    await secondAgent(f);
    const first = await givenRule(f);
    await spreadRule(f.jobDeps, f.org.id, first.id);
    const id = cardOf((await lodiMessages(f))[0])?.proposalIds[0] as string;
    await decideProposal(f.db, f.owner.id, f.org.id, id, "reject");
    // The same words given again: refused once, not offered again.
    await f.db.update(schema.contextItems).set({ status: "archived" }).where(eq(schema.contextItems.id, first.id));
    const again = await givenRule(f);
    await spreadRule(f.jobDeps, f.org.id, again.id);
    expect(await lodiMessages(f)).toHaveLength(1);
    expect(await orgContext(f)).not.toContain(RULE);
  });
});

describe("instructions that disagree", () => {
  const agentsThatDisagree = async (fx: Fixture) => {
    const nina = await createAgent(
      fx.db,
      fx.owner.id,
      fx.org.id,
      {
        name: "Nina",
        handle: "nina",
        role: "Sales",
        instructions: "Be kind.\n- Discounts up to 10% for returning buyers.",
      },
      { model: "claude-sonnet-5-5" },
    );
    const leo = await createAgent(
      fx.db,
      fx.owner.id,
      fx.org.id,
      {
        name: "Leo",
        handle: "leo",
        role: "Support",
        instructions: "- Discounts up to 15% for returning buyers.\nShort replies.",
      },
      { model: "claude-sonnet-5-5" },
    );
    return { nina, leo };
  };

  test("one card, a button per version; picking one writes its line in place of the other, and a second look waits for a change", async () => {
    f = await withRightHand(0);
    const { nina, leo } = await agentsThatDisagree(f);
    sides = [
      { agents: ["nina"], line: "- Discounts up to 10% for returning buyers.", label: "up to 10%" },
      { agents: ["@leo"], line: "- Discounts up to 15% for returning buyers.", label: "up to 15%" },
    ];
    looks = 0;
    await checkInstructionConflicts(f.jobDeps, f.org.id);
    const [message] = await lodiMessages(f);
    const card = cardOf(message);
    expect(message?.meta).toMatchObject({ bodyCode: "rule_conflict", bodyParams: { agents: "@nina e @leo" } });
    expect(card?.forUserId).toBe(f.owner.id);
    expect(card?.choices.map((c) => [c.label, c.agentIds, c.accept.length])).toEqual([
      ["up to 10%", [nina.id], 1],
      ["up to 15%", [leo.id], 1],
    ]);
    const [ten, fifteen] = card?.choices ?? [];
    await decideProposal(f.db, f.owner.id, f.org.id, ten?.accept[0] as string, "accept");
    await decideProposal(f.db, f.owner.id, f.org.id, fifteen?.accept[0] as string, "reject");
    expect((await getAgent(f.db, f.org.id, leo.id))?.instructions).toBe(
      "- Discounts up to 10% for returning buyers.\nShort replies.",
    );
    expect((await getAgent(f.db, f.org.id, nina.id))?.instructions).toContain("10%");

    // Unchanged since: no second look.
    await f.db.delete(schema.messages).where(eq(schema.messages.id, message?.id as string));
    await f.db
      .update(schema.agents)
      .set({ instructions: "- Discounts up to 15% for returning buyers.\nShort replies, always." })
      .where(eq(schema.agents.id, leo.id));
    await checkInstructionConflicts(f.jobDeps, f.org.id);
    expect(looks).toBe(2);
    // That version was turned down once: no card for it again, and no row left waiting without one.
    expect(await lodiMessages(f)).toHaveLength(0);
    expect(
      await f.db.select().from(schema.contextProposals).where(eq(schema.contextProposals.status, "pending")),
    ).toHaveLength(0);
    await checkInstructionConflicts(f.jobDeps, f.org.id);
    expect(looks).toBe(2);
  });

  test("only words found in the agents' own instructions make a card", async () => {
    f = await withRightHand(0);
    await agentsThatDisagree(f);
    const team = await f.db.select().from(schema.agents).where(eq(schema.agents.orgId, f.org.id));
    const ok = [
      { agents: ["nina"], line: "- Discounts up to 10% for returning buyers.", label: "up to 10%" },
      { agents: ["leo"], line: "- Discounts up to 15% for returning buyers.", label: "up to 15%" },
    ];
    expect(checkedSides({ sides: ok }, team)).toHaveLength(2);
    // A label the model made up, a line not in the text, one side alone, the same agent twice.
    expect(checkedSides({ sides: [ok[0], { ...ok[1], label: "about 20%" }] }, team)).toBeNull();
    expect(checkedSides({ sides: [ok[0], { ...ok[1], line: "- Discounts up to 20%." }] }, team)).toBeNull();
    expect(checkedSides({ sides: [ok[0]] }, team)).toBeNull();
    expect(checkedSides({ sides: [ok[0], { ...ok[1], agents: ["nina"] }] }, team)).toBeNull();

    sides = [ok[0], { ...ok[1], label: "about 20%" }];
    await checkInstructionConflicts(f.jobDeps, f.org.id);
    expect(await lodiMessages(f)).toHaveLength(0);
    expect(await f.db.select().from(schema.contextProposals)).toHaveLength(0);
  });

  test("the weekly look is queued once a week per workspace with the right hand, and its switch is listed once", async () => {
    f = await withRightHand(0);
    const now = new Date();
    expect(await enqueueInstructionConflicts(f.db, now)).toBe(1);
    expect(await enqueueInstructionConflicts(f.db, now)).toBe(0);
    const jobs = await f.db.select().from(schema.outbox).where(eq(schema.outbox.kind, INSTRUCTION_CONFLICTS_JOB));
    expect(jobs).toHaveLength(1);
    expect(liveLodiSwitches().filter((s) => s === "teamWatch")).toHaveLength(1);
  });
});
