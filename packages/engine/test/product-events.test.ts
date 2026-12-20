import { afterEach, expect, test } from "bun:test";
import type { AnalyticsCall, ProductAnalyticsSender } from "@agenteschat/adapters";
import { asc, type Database, type Executor, eq, schema, sql } from "@agenteschat/db";
import { createTestDatabase } from "@agenteschat/db/testing";
import {
  createOrganization,
  deleteAccount,
  enableProductEvents,
  firstIn,
  forgetIdentified,
  PRODUCT_DELETE_JOB,
  PRODUCT_EVENT_JOB,
  type ProductDeletePayload,
  type ProductEventPayload,
  productEvent,
  productEventsOn,
  sendProductDelete,
  sendProductEvents,
  setAnalyticsAsk,
  setMyProductAnalytics,
} from "../src";
import { addMember, addUser } from "./fixtures";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  enableProductEvents(false);
  forgetIdentified();
  await close?.();
  close = undefined;
});

async function start() {
  const { db, close: done } = await createTestDatabase();
  close = done;
  return db;
}

/** The analytics jobs queued, oldest first. */
async function queued(db: Database) {
  const rows = await db
    .select({ payload: schema.outbox.payload, dedupeKey: schema.outbox.dedupeKey, orgId: schema.outbox.orgId })
    .from(schema.outbox)
    .where(eq(schema.outbox.kind, PRODUCT_EVENT_JOB))
    .orderBy(asc(schema.outbox.createdAt), asc(schema.outbox.id));
  return rows.map((r) => ({ payload: r.payload as unknown as ProductEventPayload, dedupeKey: r.dedupeKey }));
}

/** The events of the jobs queued, by name, with their jobs' keys. */
async function queuedEvents(db: Database) {
  return (await queued(db)).flatMap(({ payload, dedupeKey }) =>
    payload.items.map((item) => ({ userId: payload.userId, item, dedupeKey })),
  );
}

/** A sender that keeps what it was given and answers `answer`. */
function recordingSender(answer: "sent" | "refused" = "sent") {
  const sent: AnalyticsCall[][] = [];
  const sender: ProductAnalyticsSender = {
    send: async (batch) => {
      sent.push(batch);
      return answer;
    },
    forward: async () => ({ status: 202, body: null }),
  };
  return { sent, sender };
}

test("nothing is queued until the server has a collector; then a new workspace is one event, under its maker", async () => {
  const db = await start();
  const owner = await addUser(db, "owner");
  expect(productEventsOn()).toBe(false);
  await createOrganization(db, owner.id, { name: "Before" });
  expect(await queued(db)).toEqual([]);

  enableProductEvents();
  expect(productEventsOn()).toBe(true);
  const { organization } = await createOrganization(db, owner.id, { name: "After", mode: "personal" });
  const events = await queuedEvents(db);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    userId: owner.id,
    item: { type: "track", event: "workspace_created", props: { mode: "personal", workspace: organization.id } },
    dedupeKey: null,
  });
  const item = events[0]?.item;
  expect(typeof item?.id).toBe("string");
  expect(Number.isNaN(Date.parse(item?.at ?? ""))).toBe(false);
});

test("`once` and a workspace's first are queued once; with no person behind it, nothing is", async () => {
  const db = await start();
  enableProductEvents();
  const owner = await addUser(db, "owner");
  const { organization } = await createOrganization(db, owner.id, { name: "Team" });
  const orgId = organization.id;
  const before = (await queuedEvents(db)).length;

  const first = { event: "first_skill_added" as const, is: async () => true };
  await productEvent(db, { orgId, userId: owner.id, event: "skill_added", props: { source: "zip" }, first });
  await productEvent(db, { orgId, userId: owner.id, event: "skill_added", props: { source: "zip" }, first });
  await productEvent(db, { orgId, userId: owner.id, event: "member_joined", once: `${orgId}:${owner.id}` });
  await productEvent(db, { orgId, userId: owner.id, event: "member_joined", once: `${orgId}:${owner.id}` });
  await productEvent(db, { orgId, userId: null, event: "routine_created" });
  await productEvent(db, { orgId, userId: undefined, event: "routine_created" });

  const events = (await queuedEvents(db)).slice(before);
  expect(events.map((e) => [e.item.event, e.dedupeKey])).toEqual([
    ["skill_added", null],
    ["first_skill_added", `${PRODUCT_EVENT_JOB}:first_skill_added:${orgId}`],
    ["skill_added", null],
    ["member_joined", `${PRODUCT_EVENT_JOB}:member_joined:${orgId}:${owner.id}`],
  ]);
  expect(events[0]?.item).toMatchObject({ props: { source: "zip", workspace: orgId } });
});

test("a check that fails never fails what the event describes", async () => {
  const db = await start();
  enableProductEvents();
  const owner = await addUser(db, "owner");
  const { organization } = await createOrganization(db, owner.id, { name: "Team" });
  const broken = {
    event: "first_routine_created" as const,
    is: async (): Promise<boolean> => {
      throw new Error("down");
    },
  };
  await expect(
    productEvent(db, { orgId: organization.id, userId: owner.id, event: "routine_created", first: broken }),
  ).resolves.toBeUndefined();
});

test("a statement that fails inside the change's transaction leaves the change to commit", async () => {
  const db = await start();
  enableProductEvents();
  const owner = await addUser(db, "owner");
  const { organization } = await createOrganization(db, owner.id, { name: "Team" });
  const failing = {
    event: "first_routine_created" as const,
    is: async (tx: Executor): Promise<boolean> => {
      await tx.execute(sql`select 1 / 0`);
      return true;
    },
  };
  await db.transaction(async (tx) => {
    await productEvent(tx, { orgId: organization.id, userId: owner.id, event: "routine_created", first: failing });
    await tx.update(schema.organizations).set({ name: "Renamed" }).where(eq(schema.organizations.id, organization.id));
  });
  const [row] = await db
    .select({ name: schema.organizations.name })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, organization.id));
  expect(row?.name).toBe("Renamed");
  // The event went with its savepoint; the workspace's own stays.
  expect((await queuedEvents(db)).map((e) => e.item.event)).toEqual(["workspace_created"]);
});

test("the first member is the first one in after whoever made the workspace", async () => {
  const db = await start();
  const owner = await addUser(db, "owner");
  const { organization } = await createOrganization(db, owner.id, { name: "Team" });
  const isFirst = firstIn.member(organization.id);
  await addMember(db, organization.id, "member", "first");
  expect(await isFirst(db)).toBe(true);
  await addMember(db, organization.id, "member", "second");
  expect(await isFirst(db)).toBe(false);
});

test("the job says who the person is once, then their events, while they allow it", async () => {
  const db = await start();
  const person = await addUser(db, "person");
  await db.update(schema.users).set({ locale: "en", productAnalyticsAsk: false }).where(eq(schema.users.id, person.id));
  const email = person.email;
  const payload: ProductEventPayload = {
    userId: person.id,
    items: [
      {
        type: "track",
        id: "e-1",
        event: "first_connector_connected",
        props: { kind: "catalog", workspace: "org-1" },
        at: "2026-12-03T12:00:01.000Z",
      },
    ],
  };
  const { sent, sender } = recordingSender();

  await sendProductEvents({ db, sender }, payload);
  const context = { traits: { email, language: "en" }, library: { name: "agentes.chat-server" } };
  expect(sent).toHaveLength(1);
  const [identify, track] = sent[0] ?? [];
  expect(identify).toMatchObject({ type: "identify", userId: person.id, traits: { email, language: "en" }, context });
  expect(track).toEqual({
    type: "track",
    messageId: "e-1",
    userId: person.id,
    event: "first_connector_connected",
    properties: { kind: "catalog", workspace: "org-1" },
    timestamp: "2026-12-03T12:00:01.000Z",
    context,
  });

  // Said once: the next batch is the events alone, until the e-mail changes.
  await sendProductEvents({ db, sender }, payload);
  expect(sent[1]?.map((c) => c.type)).toEqual(["track"]);
  await db.update(schema.users).set({ email: "new@example.com" }).where(eq(schema.users.id, person.id));
  await sendProductEvents({ db, sender }, payload);
  expect(sent[2]?.map((c) => c.type)).toEqual(["identify", "track"]);

  // Turned off after it was queued: what was waiting stays here.
  await setMyProductAnalytics(db, person.id, false);
  await sendProductEvents({ db, sender }, payload);
  expect(sent).toHaveLength(3);

  await setMyProductAnalytics(db, person.id, true);
  await sendProductEvents({ db, sender: null }, payload);
  await sendProductEvents({ db, sender }, { ...payload, userId: "gone" });
  expect(sent).toHaveLength(3);
});

test("a refused batch says who the person is again next time; no language, none said", async () => {
  const db = await start();
  const person = await addUser(db, "person");
  await db.update(schema.users).set({ locale: null, productAnalyticsAsk: false }).where(eq(schema.users.id, person.id));
  const payload: ProductEventPayload = {
    userId: person.id,
    items: [{ type: "track", id: "e-1", event: "skill_added", props: {}, at: "2026-12-03T12:00:00.000Z" }],
  };
  const refused = recordingSender("refused");
  await sendProductEvents({ db, sender: refused.sender }, payload);
  const { sent, sender } = recordingSender();
  await sendProductEvents({ db, sender }, payload);
  expect(sent[0]?.map((c) => c.type)).toEqual(["identify", "track"]);
  const identify = sent[0]?.[0];
  expect(identify?.type === "identify" && identify.traits).toEqual({ email: person.email });
});

test("without a choice, events go only once the person was seen where nobody asks first; a yes goes anywhere", async () => {
  const db = await start();
  const person = await addUser(db, "person");
  const { sent, sender } = recordingSender();
  const payload: ProductEventPayload = {
    userId: person.id,
    items: [{ type: "track", id: "e-1", event: "skill_added", props: {}, at: "2026-12-03T12:00:00.000Z" }],
  };
  const batches = async () => {
    await sendProductEvents({ db, sender }, payload);
    return sent.length;
  };
  expect(await batches()).toBe(0);
  await setAnalyticsAsk(db, person.id, false);
  expect(await batches()).toBe(1);
  await setAnalyticsAsk(db, person.id, true);
  expect(await batches()).toBe(1);
  await setMyProductAnalytics(db, person.id, true);
  expect(await batches()).toBe(2);
});

test("a deleted account: the collector is told to delete the person, whatever they chose, with one id for every try", async () => {
  const db = await start();
  const person = await addUser(db, "person");
  await setMyProductAnalytics(db, person.id, false);
  enableProductEvents();
  await deleteAccount(db, person.id);
  const jobs = await db.select().from(schema.outbox).where(eq(schema.outbox.kind, PRODUCT_DELETE_JOB));
  expect(jobs.map((j) => j.orgId)).toEqual([null]);
  const payload = jobs[0]?.payload as unknown as ProductDeletePayload;
  const { sent, sender } = recordingSender();
  await sendProductDelete(sender, payload);
  await sendProductDelete(sender, payload);
  expect(sent[1]).toEqual(sent[0] as AnalyticsCall[]);
  expect(sent[0]).toEqual([
    {
      type: "delete",
      messageId: expect.any(String),
      userId: person.id,
      timestamp: expect.any(String),
      context: { traits: { email: person.email }, library: { name: "agentes.chat-server" } },
    },
  ]);
  // The collector out of reach: the job fails, for a retry.
  const down = { ...sender, send: () => Promise.reject(new Error("down")) };
  await expect(sendProductDelete(down, payload)).rejects.toThrow("down");
  // Refused, or no collector for now: an event would be dropped, a deletion isn't.
  await expect(sendProductDelete({ ...sender, send: async () => "refused" }, payload)).rejects.toThrow("refused");
  await expect(sendProductDelete(null, payload)).rejects.toThrow("no collector");
});
