import { afterEach, expect, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import { listCodeSessions, recordCodeSessionPlan } from "../src";
import { type Fixture, setup } from "./fixtures";

let f: Fixture | undefined;
afterEach(async () => {
  await f?.close();
  f = undefined;
});

const MIN = 60_000;

/** A session of the fixture's agent whose conversation holds messages written `minutesAgo`; the last one deleted. */
async function session(fx: Fixture, title: string, minutesAgo: number[], deleteLast = false) {
  const [channel] = await fx.db
    .insert(schema.channels)
    .values({ orgId: fx.org.id, name: title, kind: "code", visibility: "private", createdByUserId: fx.owner.id })
    .returning({ id: schema.channels.id });
  const channelId = channel?.id ?? "";
  await fx.db.insert(schema.channelMembers).values({ orgId: fx.org.id, channelId, userId: fx.owner.id });
  const ids: string[] = [];
  for (const [i, ago] of minutesAgo.entries()) {
    const [m] = await fx.db
      .insert(schema.messages)
      .values({
        orgId: fx.org.id,
        channelId,
        authorType: "person",
        authorUserId: fx.owner.id,
        body: `${title} ${i}`,
        createdAt: new Date(Date.now() - ago * MIN),
        ...(deleteLast && i === minutesAgo.length - 1 ? { deletedAt: new Date() } : {}),
      })
      .returning({ id: schema.messages.id });
    ids.push(m?.id ?? "");
  }
  await fx.db.insert(schema.codeSessions).values({
    orgId: fx.org.id,
    channelId,
    rootMessageId: ids[0] ?? "",
    agentId: fx.agent.id,
    repo: "acme/rockets",
    repoDir: "repos/acme/rockets",
    title,
    createdBy: fx.owner.id,
  });
}

test("each session's last activity is its conversation's newest message left, and the list sorts by it", async () => {
  f = await setup();
  await session(f, "older", [50, 40]);
  await session(f, "newer", [30, 10]);
  await session(f, "deleted", [60, 20, 1], true);
  const list = await listCodeSessions(f.db, f.owner.id, f.org.id);
  const minutesAgo = (iso: string) => Math.round((Date.now() - Date.parse(iso)) / MIN);
  expect(list.map((s) => [s.title, minutesAgo(s.lastAt)])).toEqual([
    ["newer", 10],
    ["deleted", 20],
    ["older", 40],
  ]);
});

test("the plan the writing turn's CLI keeps is the session's, the whole list each time; the same list again changes nothing", async () => {
  f = await setup();
  await session(f, "plan", [5]);
  const [row] = await f.db.select().from(schema.codeSessions);
  const deps = { db: f.db, pubsub: f.pubsub };
  const items = [
    { title: "Ler as duas telas", status: "done" as const },
    { title: "Abrir o PR", status: "doing" as const },
  ];
  // The turn that changes the files keeps the plan (ADR 0215 §15).
  const writer = crypto.randomUUID();
  await f.db
    .update(schema.codeSessions)
    .set({ writerRunId: writer })
    .where(eq(schema.codeSessions.id, row?.id ?? ""));
  const first = await recordCodeSessionPlan(deps, f.org.id, row?.channelId ?? "", items, writer);
  expect(first?.plan?.items).toEqual(items);
  const again = await recordCodeSessionPlan(deps, f.org.id, row?.channelId ?? "", items, writer);
  expect(again?.plan?.at).toBe(first?.plan?.at);
  const [listed] = await listCodeSessions(f.db, f.owner.id, f.org.id);
  expect(listed?.plan?.items).toEqual(items);
  // A turn that only reads keeps none of its own.
  const reader = await recordCodeSessionPlan(deps, f.org.id, row?.channelId ?? "", items.slice(1), crypto.randomUUID());
  expect(reader?.plan?.items).toEqual(items);
  // Another conversation holds no session: nothing to keep.
  expect(await recordCodeSessionPlan(deps, f.org.id, f.general.id, items, writer)).toBeNull();
});
