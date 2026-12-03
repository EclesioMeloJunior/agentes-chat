import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Database, eq, schema, sql } from "@agenteschat/db";
import { createTestDatabase } from "@agenteschat/db/testing";
import {
  agentView,
  closeSetup,
  confirmSetupStep,
  createAgent,
  createOrganization,
  insertMessage,
  markSetupUsed,
  NotFoundError,
  newSetup,
  setupOf,
  transitionRun,
} from "../src";
import { addMember, addUser } from "./fixtures";

// A new agent's setup checklist (ADR 0155 §2): every new agent starts with one, whichever way it was made; its owner
// or whoever manages agents confirms its steps; agents made before it keep none.

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

const MODEL = { model: "claude-sonnet-5-5" };

async function workspace() {
  const t = await createTestDatabase();
  close = t.close;
  const db: Database = t.db;
  const owner = await addUser(db, "ana");
  const { organization: org } = await createOrganization(db, owner.id, { name: "Acme" });
  const member = await addMember(db, org.id, "member");
  const admin = await addMember(db, org.id, "admin");
  return { db, owner, org, member, admin };
}

async function stored(db: Database, agentId: string) {
  const { agents } = schema;
  const [row] = await db.select({ setup: agents.setup }).from(agents).where(eq(agents.id, agentId));
  return row?.setup ?? null;
}

describe("setup checklist", () => {
  test("a new agent starts with it, with the role it was made from; no role is none", async () => {
    const w = await workspace();
    const nina = await createAgent(
      w.db,
      w.owner.id,
      w.org.id,
      { name: "Nina", handle: "nina", setup: { role: "support" } },
      MODEL,
    );
    // Who talks to it and how it works have good defaults: they start done.
    expect(agentView(nina).setup).toEqual({ role: "support", done: ["who", "how"] });
    const sol = await createAgent(w.db, w.owner.id, w.org.id, { name: "Sol", handle: "sol" }, MODEL);
    expect(agentView(sol).setup).toEqual({ role: null, done: ["who", "how"] });
    // Something that isn't a role id is no role.
    const odd = await createAgent(
      w.db,
      w.owner.id,
      w.org.id,
      { name: "Odd", handle: "odd", setup: { role: "Atendimento ao cliente" } },
      MODEL,
    );
    expect(agentView(odd).setup).toEqual({ role: null, done: ["who", "how"] });
  });

  test("a new workspace's right hand starts its first-run checklist (ADR 0155 §6)", async () => {
    const w = await workspace();
    const [lodi] = await w.db
      .select({ setup: schema.agents.setup })
      .from(schema.agents)
      .where(eq(schema.agents.builtin, "right_hand"));
    expect(lodi?.setup).toEqual({ role: null, done: [] });
  });

  test("on the right hand only Agora não is stored, on apps and people, by who may connect or invite", async () => {
    const w = await workspace();
    const [lodi] = await w.db.select().from(schema.agents).where(eq(schema.agents.builtin, "right_hand"));
    const id = lodi?.id ?? "";
    await confirmSetupStep(w.db, w.owner.id, w.org.id, id, "apps");
    await confirmSetupStep(w.db, w.owner.id, w.org.id, id, "people");
    expect(await stored(w.db, id)).toEqual({ role: null, done: ["apps", "people"] });
    // The other rows read done from the data alone, and a new agent's steps aren't its.
    for (const step of ["about", "team", "ai", "where"] as const) {
      await expect(confirmSetupStep(w.db, w.owner.id, w.org.id, id, step)).rejects.toBeInstanceOf(NotFoundError);
    }
    // And a new agent's checklist has no first-run rows.
    const leo = await createAgent(w.db, w.owner.id, w.org.id, { name: "Leo", handle: "leo" }, MODEL);
    await expect(confirmSetupStep(w.db, w.owner.id, w.org.id, leo.id, "people")).rejects.toBeInstanceOf(NotFoundError);
    expect(await stored(w.db, id)).toEqual({ role: null, done: ["apps", "people"] });
  });

  test("its owner confirms a step once; twice changes nothing; the order is kept", async () => {
    const w = await workspace();
    // A member's own agent, made for them by the workspace's owner.
    const leo = await createAgent(
      w.db,
      w.owner.id,
      w.org.id,
      { name: "Leo", handle: "leo", ownerUserId: w.member.id },
      MODEL,
    );
    await confirmSetupStep(w.db, w.member.id, w.org.id, leo.id, "where");
    await confirmSetupStep(w.db, w.member.id, w.org.id, leo.id, "apps");
    await confirmSetupStep(w.db, w.member.id, w.org.id, leo.id, "where");
    expect(await stored(w.db, leo.id)).toEqual({ role: null, done: ["who", "how", "where", "apps"] });
  });

  test("whoever manages agents confirms any agent's; another member can't", async () => {
    const w = await workspace();
    const leo = await createAgent(w.db, w.owner.id, w.org.id, { name: "Leo", handle: "leo" }, MODEL);
    await confirmSetupStep(w.db, w.admin.id, w.org.id, leo.id, "where");
    expect(await stored(w.db, leo.id)).toEqual({ role: null, done: ["who", "how", "where"] });
    await expect(confirmSetupStep(w.db, w.member.id, w.org.id, leo.id, "apps")).rejects.toBeInstanceOf(NotFoundError);
    expect(await stored(w.db, leo.id)).toEqual({ role: null, done: ["who", "how", "where"] });
  });

  test("its owner or whoever manages agents closes it on its page, whatever is left; nobody else; twice changes nothing", async () => {
    const w = await workspace();
    const leo = await createAgent(
      w.db,
      w.owner.id,
      w.org.id,
      { name: "Leo", handle: "leo", ownerUserId: w.member.id },
      MODEL,
    );
    const other = await addMember(w.db, w.org.id, "member", "caio");
    await expect(closeSetup(w.db, other.id, w.org.id, leo.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await stored(w.db, leo.id)).toEqual({ role: null, done: ["who", "how"] });
    await closeSetup(w.db, w.member.id, w.org.id, leo.id);
    await closeSetup(w.db, w.member.id, w.org.id, leo.id);
    expect(await stored(w.db, leo.id)).toEqual({ role: null, done: ["who", "how"], closed: true });
    // Its steps still confirm (in its chat), and it reads back closed.
    await confirmSetupStep(w.db, w.admin.id, w.org.id, leo.id, "where");
    expect(setupOf(await stored(w.db, leo.id))).toEqual({ role: null, done: ["who", "how", "where"], closed: true });
    // An admin closes anyone's.
    const bia = await createAgent(w.db, w.owner.id, w.org.id, { name: "Bia", handle: "bia" }, MODEL);
    await closeSetup(w.db, w.admin.id, w.org.id, bia.id);
    expect(await stored(w.db, bia.id)).toMatchObject({ closed: true });
    // The right hand's first run isn't closed this way.
    const [lodi] = await w.db.select().from(schema.agents).where(eq(schema.agents.builtin, "right_hand"));
    await expect(closeSetup(w.db, w.owner.id, w.org.id, lodi?.id ?? "")).rejects.toBeInstanceOf(NotFoundError);
    expect(await stored(w.db, lodi?.id ?? "")).toEqual({ role: null, done: [] });
  });

  test("an agent made before the checklist keeps none", async () => {
    const w = await workspace();
    const old = await createAgent(w.db, w.owner.id, w.org.id, { name: "Old", handle: "old" }, MODEL);
    await w.db.update(schema.agents).set({ setup: null }).where(eq(schema.agents.id, old.id));
    await confirmSetupStep(w.db, w.owner.id, w.org.id, old.id, "ai");
    await closeSetup(w.db, w.owner.id, w.org.id, old.id);
    expect(await stored(w.db, old.id)).toBeNull();
  });

  test("the migration gives the checklist to the right hand of workspaces with no agent besides it", async () => {
    const w = await workspace();
    const other = await createOrganization(w.db, w.owner.id, { name: "Beta" });
    await createAgent(w.db, w.owner.id, other.organization.id, { name: "Leo", handle: "leo" }, MODEL);
    await w.db.update(schema.agents).set({ setup: null }).where(eq(schema.agents.builtin, "right_hand"));
    const file = readFileSync(join(import.meta.dir, "../../db/migrations/0241_agent_setup.sql"), "utf8");
    const backfill = file.split("--> statement-breakpoint")[1] ?? "";
    await w.db.execute(sql.raw(backfill));
    const rows = await w.db
      .select({ orgId: schema.agents.orgId, setup: schema.agents.setup })
      .from(schema.agents)
      .where(eq(schema.agents.builtin, "right_hand"));
    const of = (orgId: string) => rows.find((r) => r.orgId === orgId)?.setup ?? null;
    expect(of(w.org.id)).toEqual({ role: null, done: [] });
    expect(of(other.organization.id)).toBeNull();
  });

  /** A run of the agent in #general, at `status`. */
  async function runOf(w: Awaited<ReturnType<typeof workspace>>, agentId: string, status: "running" | "done") {
    const [general] = await w.db
      .select()
      .from(schema.channels)
      .where(sql`${schema.channels.orgId} = ${w.org.id} and ${schema.channels.name} = 'general'`);
    if (!general) throw new Error("no #general");
    const msg = await insertMessage(w.db, {
      orgId: w.org.id,
      channelId: general.id,
      author: { type: "person", userId: w.owner.id },
      body: "hi",
    });
    const [run] = await w.db
      .insert(schema.agentRuns)
      .values({
        orgId: w.org.id,
        agentId,
        channelId: general.id,
        threadRootId: msg.id,
        triggerMessageId: msg.id,
        trigger: "mention",
        hop: 1,
        status,
      })
      .returning();
    if (!run) throw new Error("no run");
    return run;
  }

  test("an agent that finished a run is in use: its checklist reads used; a failed run doesn't count", async () => {
    const w = await workspace();
    const leo = await createAgent(w.db, w.owner.id, w.org.id, { name: "Leo", handle: "leo" }, MODEL);
    const failed = await runOf(w, leo.id, "running");
    await transitionRun(w.db, failed.id, "running", "failed", { error: "x" });
    expect(await stored(w.db, leo.id)).toEqual({ role: null, done: ["who", "how"] });
    const run = await runOf(w, leo.id, "running");
    await transitionRun(w.db, run.id, "running", "done");
    expect(setupOf(await stored(w.db, leo.id))).toEqual({ role: null, done: ["who", "how"], used: true });
    // The right hand's first run keeps its rows, and an agent with no checklist keeps none.
    const [rightHand] = await w.db.select().from(schema.agents).where(eq(schema.agents.builtin, "right_hand"));
    await markSetupUsed(w.db, w.org.id, rightHand?.id ?? "");
    expect(await stored(w.db, rightHand?.id ?? "")).toEqual({ role: null, done: [] });
    const old = await createAgent(w.db, w.owner.id, w.org.id, { name: "Old", handle: "old" }, MODEL);
    await w.db.update(schema.agents).set({ setup: null }).where(eq(schema.agents.id, old.id));
    await markSetupUsed(w.db, w.org.id, old.id);
    expect(await stored(w.db, old.id)).toBeNull();
  });

  test("the migration marks in use the agents that already finished a run, not the right hand", async () => {
    const w = await workspace();
    const leo = await createAgent(w.db, w.owner.id, w.org.id, { name: "Leo", handle: "leo" }, MODEL);
    const bia = await createAgent(w.db, w.owner.id, w.org.id, { name: "Bia", handle: "bia" }, MODEL);
    await runOf(w, leo.id, "done");
    await runOf(w, bia.id, "running");
    const [rightHand] = await w.db.select().from(schema.agents).where(eq(schema.agents.builtin, "right_hand"));
    await runOf(w, rightHand?.id ?? "", "done");
    const file = readFileSync(join(import.meta.dir, "../../db/migrations/0382_agents_setup_used.sql"), "utf8");
    await w.db.execute(sql.raw(file));
    expect(await stored(w.db, leo.id)).toEqual({ role: null, done: ["who", "how"], used: true });
    expect(await stored(w.db, bia.id)).toEqual({ role: null, done: ["who", "how"] });
    expect(await stored(w.db, rightHand?.id ?? "")).toEqual({ role: null, done: [] });
  });

  test("reading it drops what isn't a step or a role", () => {
    expect(setupOf(null)).toBeNull();
    expect(setupOf({ role: "dev", done: ["ai", "nope", "ai", "how"] })).toEqual({ role: "dev", done: ["ai", "how"] });
    expect(setupOf({ role: 7, done: "ai" })).toEqual({ role: null, done: [] });
    expect(setupOf({ role: null, done: [], closed: true })).toEqual({ role: null, done: [], closed: true });
    expect(setupOf({ role: null, done: [], closed: "yes" })).toEqual({ role: null, done: [] });
    expect(newSetup(undefined)).toEqual({ role: null, done: ["who", "how"] });
  });

  test("its card's hello, starter and apps are kept, trimmed and capped (ADR 0164); odd ones dropped", () => {
    expect(
      newSetup(null, {
        hello: "  Vou cuidar da sua agenda.  ",
        starter: "clara",
        apps: { "google-calendar": "write", todoist: "read", "Bad Id": "write", notion: "admin" },
      }),
    ).toEqual({
      role: null,
      done: ["who", "how"],
      hello: "Vou cuidar da sua agenda.",
      starter: "clara",
      apps: { "google-calendar": "write", todoist: "read" },
    });
    // Nothing to keep: no key at all, as an agent made before the card reads.
    expect(Object.keys(newSetup("dev", { hello: "   ", starter: "Clara!", apps: {} }))).toEqual(["role", "done"]);
    expect(newSetup(null, { hello: "x".repeat(900) }).hello).toHaveLength(500);
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`app-${i}`, "read"]));
    expect(Object.keys(newSetup(null, { apps: many }).apps ?? {})).toHaveLength(12);
    // Read back from the database the same way.
    expect(setupOf({ role: "dev", done: ["ai"], hello: "Oi", apps: { github: "write", x: 3 } })).toEqual({
      role: "dev",
      done: ["ai"],
      hello: "Oi",
      apps: { github: "write" },
    });
  });

  test("a new agent made from its card keeps what the card said", async () => {
    const w = await workspace();
    const clara = await createAgent(
      w.db,
      w.owner.id,
      w.org.id,
      {
        name: "Clara",
        handle: "clara",
        setup: {
          role: null,
          hello: "Vou cuidar da sua agenda.",
          starter: "clara",
          apps: { "google-calendar": "write" },
        },
      },
      MODEL,
    );
    expect(agentView(clara).setup).toEqual({
      role: null,
      done: ["who", "how"],
      hello: "Vou cuidar da sua agenda.",
      starter: "clara",
      apps: { "google-calendar": "write" },
    });
    expect(await stored(w.db, clara.id)).toMatchObject({ starter: "clara", apps: { "google-calendar": "write" } });
  });
});
