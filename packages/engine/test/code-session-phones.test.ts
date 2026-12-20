import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { and, eq, schema } from "@agenteschat/db";
import {
  addCodeSessionDevice,
  CODE_SESSION_DEVICES_MAX,
  type CodeSessionRow,
  codeSessionDevicesBrief,
  ForbiddenError,
  getCodeSession,
  joinCodeSessionDevice,
  NotFoundError,
  removeCodeSessionDevice,
  sessionDevicesOf,
} from "../src";
import { codeSession, pairedComputer } from "./code-session-helpers";
import { addMember, type Fixture, setup } from "./fixtures";

/**
 * A code session's phones (ADR 0215 §18): the people in it add and take out the phones it shows, its own agent's use
 * adds one, a phone its owner adds is allowed for the session while it is open, and each reader sees whether they may
 * watch each one.
 */

setDefaultTimeout(30_000);

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

type Audience = { mode: "everyone" | "people" | "owner"; userIds?: string[] };

/** A phone on `machineId`, its own rule (not its computer's): its owner's, unless the audience says more. */
async function phone(machineId: string, ownerUserId: string, name: string, audience: Audience = { mode: "owner" }) {
  const [row] = await f.db
    .insert(schema.machinePhones)
    .values({
      orgId: f.org.id,
      machineId,
      platform: "android",
      serial: `serial-${crypto.randomUUID().slice(0, 8)}`,
      name,
      ownerUserId,
      followsHost: false,
      audienceMode: audience.mode,
      audienceUserIds: audience.userIds ?? [],
    })
    .returning();
  if (!row) throw new Error("no phone");
  return row.id;
}

/** Dev's session on the owner's computer, with Ana (a member) in its conversation too. */
async function sessionWithAna() {
  f = await setup();
  const mac = await pairedComputer(f, "Mac");
  const row = await codeSession(f, { machineId: mac });
  const ana = await addMember(f.db, f.org.id, "member", "Ana");
  await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: row.channelId, userId: ana.id });
  return { mac, row, ana };
}

const deps = () => ({ db: f.db, pubsub: f.pubsub });
const add = (userId: string, row: CodeSessionRow, phoneId: string) =>
  addCodeSessionDevice(deps(), userId, f.org.id, row.id, phoneId);
const remove = (userId: string, row: CodeSessionRow, phoneId: string) =>
  removeCodeSessionDevice(deps(), userId, f.org.id, row.id, phoneId);
const consent = (row: CodeSessionRow) =>
  f.db
    .select()
    .from(schema.deviceAccessRequests)
    .where(and(eq(schema.deviceAccessRequests.orgId, f.org.id), eq(schema.deviceAccessRequests.codeSessionId, row.id)));
const watching = async (userId: string, row: CodeSessionRow) =>
  (await getCodeSession(f.db, userId, f.org.id, row.id)).devices?.map((d) => [d.phoneId, d.watch]);

describe("adding a phone", () => {
  test("by its owner: shown, and allowed for the session, so everyone in it may watch it", async () => {
    const { mac, row, ana } = await sessionWithAna();
    const pixel = await phone(mac, f.owner.id, "Pixel");
    const view = await add(f.owner.id, row, pixel);
    expect(view.devices).toEqual([
      { phoneId: pixel, addedBy: { type: "person", id: f.owner.id }, at: expect.any(String), watch: true },
    ]);
    // A decided "Allow for this session" of the owner's, bound to the session.
    expect(await consent(row)).toMatchObject([
      {
        phoneId: pixel,
        machineId: mac,
        agentId: f.agent.id,
        requesterUserId: f.owner.id,
        decidedByUserId: f.owner.id,
        status: "once",
      },
    ]);
    expect(await watching(ana.id, row)).toEqual([[pixel, true]]);
    // Again: nothing changes, and no second permission.
    expect((await add(f.owner.id, row, pixel)).devices).toHaveLength(1);
    expect(await consent(row)).toHaveLength(1);
    // Only `devices` changed: the sessions' list keeps its order.
    const [now] = await f.db.select().from(schema.codeSessions).where(eq(schema.codeSessions.id, row.id));
    expect(now?.updatedAt).toEqual(row.updatedAt);
  });

  test("by someone else: a phone they may use, or one the session may; never another; a gone phone", async () => {
    const { mac, row, ana } = await sessionWithAna();
    const owners = await phone(mac, f.owner.id, "Owner's phone");
    await expect(add(ana.id, row, owners)).rejects.toMatchObject({
      name: "ForbiddenError",
      code: "code_session.device_not_allowed",
    });
    const shared = await phone(mac, f.owner.id, "Test phone", { mode: "everyone" });
    expect((await add(ana.id, row, shared)).devices).toMatchObject([
      { phoneId: shared, addedBy: { type: "person", id: ana.id }, watch: true },
    ]);
    // Someone else's add allows nothing for the session.
    expect(await consent(row)).toEqual([]);

    // Allowed for the session by its owner: then anyone it answers may add it back.
    await add(f.owner.id, row, owners);
    await remove(ana.id, row, owners);
    expect((await add(ana.id, row, owners)).devices?.map((d) => d.phoneId)).toEqual([shared, owners]);

    await expect(add(ana.id, row, crypto.randomUUID())).rejects.toMatchObject({
      name: "NotFoundError",
      code: "code_session.device_gone",
    });
    await f.db.update(schema.machinePhones).set({ deletedAt: new Date() }).where(eq(schema.machinePhones.id, shared));
    await expect(add(ana.id, row, shared)).rejects.toMatchObject({ code: "code_session.device_gone" });
  });

  test(`at most ${CODE_SESSION_DEVICES_MAX}: one more is refused with the cap; one gone from the workspace doesn't count`, async () => {
    const { mac, row } = await sessionWithAna();
    const ids: string[] = [];
    for (let i = 0; i < CODE_SESSION_DEVICES_MAX + 1; i++) ids.push(await phone(mac, f.owner.id, `Phone ${i + 1}`));
    for (const id of ids.slice(0, CODE_SESSION_DEVICES_MAX)) await add(f.owner.id, row, id);
    const fifth = ids[CODE_SESSION_DEVICES_MAX] as string;
    await expect(add(f.owner.id, row, fifth)).rejects.toMatchObject({
      name: "ConflictError",
      code: "code_session.devices_full",
      params: { max: CODE_SESSION_DEVICES_MAX },
    });
    await f.db
      .update(schema.machinePhones)
      .set({ deletedAt: new Date() })
      .where(eq(schema.machinePhones.id, ids[0] as string));
    const view = await add(f.owner.id, row, fifth);
    expect(view.devices?.map((d) => d.phoneId)).toEqual(ids.slice(1));
    expect((await sessionDevicesOf(f.db, f.org.id, row.id))?.shown).toEqual(ids.slice(1));
  });

  test("only someone its agent answers, in the session's conversation, while it is open", async () => {
    const { mac, row, ana } = await sessionWithAna();
    const shared = await phone(mac, f.owner.id, "Test phone", { mode: "everyone" });
    const outsider = await addMember(f.db, f.org.id, "member", "Bia");
    await expect(add(outsider.id, row, shared)).rejects.toThrow();
    await f.db
      .update(schema.agents)
      .set({ audienceMode: "people", audienceUserIds: [] })
      .where(eq(schema.agents.id, f.agent.id));
    await expect(add(ana.id, row, shared)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(remove(ana.id, row, shared)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await sessionDevicesOf(f.db, f.org.id, row.id))?.shown).toEqual([]);
    await f.db.update(schema.codeSessions).set({ archivedAt: new Date() }).where(eq(schema.codeSessions.id, row.id));
    await expect(add(f.owner.id, row, shared)).rejects.toBeInstanceOf(NotFoundError);
    expect(await sessionDevicesOf(f.db, f.org.id, row.id)).toBeNull();
  });
});

describe("taking a phone out", () => {
  test("by its owner ends the session's permission; by anyone else only hides it, and its agent doesn't add it back", async () => {
    const { mac, row, ana } = await sessionWithAna();
    const pixel = await phone(mac, f.owner.id, "Pixel");
    await add(f.owner.id, row, pixel);
    // An "Always" answered in the session ends with it too.
    await f.db.insert(schema.deviceAccessRequests).values({
      orgId: f.org.id,
      machineId: mac,
      phoneId: pixel,
      requesterUserId: ana.id,
      agentId: f.agent.id,
      codeSessionId: row.id,
      status: "always",
      decidedByUserId: f.owner.id,
      decidedAt: new Date(),
      expiresAt: new Date(Date.now() + 3600_000),
    });

    expect((await remove(ana.id, row, pixel)).devices).toEqual([]);
    expect((await consent(row)).map((r) => r.status).sort()).toEqual(["always", "once"]);
    expect(await sessionDevicesOf(f.db, f.org.id, row.id)).toEqual({ shown: [], removed: [pixel], machineId: mac });
    // Its agent using it again doesn't bring it back; a person's add does.
    const ctx = {
      orgId: f.org.id,
      agentId: f.agent.id,
      channelId: row.channelId,
      codeSession: { id: row.id, place: null },
    };
    expect(await joinCodeSessionDevice(deps(), ctx, pixel)).toBe("removed");
    expect((await add(ana.id, row, pixel)).devices?.map((d) => d.phoneId)).toEqual([pixel]);

    expect((await remove(f.owner.id, row, pixel)).devices).toEqual([]);
    expect((await consent(row)).map((r) => r.status)).toEqual(["expired", "expired"]);
    // With the permission gone, Ana can't add it back.
    await expect(add(ana.id, row, pixel)).rejects.toMatchObject({ code: "code_session.device_not_allowed" });
    // A phone the session doesn't show: nothing changes.
    expect((await remove(f.owner.id, row, pixel)).devices).toEqual([]);
  });
});

describe("the session's phones for its agent and its readers", () => {
  test("its agent's use adds a phone, once; a called-in agent's and a turn outside a session add none", async () => {
    const { mac, row } = await sessionWithAna();
    const pixel = await phone(mac, f.owner.id, "Pixel");
    const ctx = {
      orgId: f.org.id,
      agentId: f.agent.id,
      channelId: row.channelId,
      codeSession: { id: row.id, place: null },
    };
    expect(await joinCodeSessionDevice(deps(), ctx, pixel)).toBe("added");
    expect(await joinCodeSessionDevice(deps(), ctx, pixel)).toBe("there");
    expect((await getCodeSession(f.db, f.owner.id, f.org.id, row.id)).devices).toMatchObject([
      { phoneId: pixel, addedBy: { type: "agent", id: f.agent.id }, watch: true },
    ]);
    expect(await joinCodeSessionDevice(deps(), { ...ctx, codeSession: { place: null } }, pixel)).toBeNull();
    expect(await joinCodeSessionDevice(deps(), { ...ctx, codeSession: null }, pixel)).toBeNull();
  });

  test("each reader watches by their own permission or the session's; phones gone from the workspace are left out", async () => {
    const { mac, row, ana } = await sessionWithAna();
    const rafa = await addMember(f.db, f.org.id, "member", "Rafa");
    await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: row.channelId, userId: rafa.id });
    // The owner's phone, which Rafa may use too: added by Rafa, so not allowed for the session.
    const lent = await phone(mac, f.owner.id, "Lent phone", { mode: "people", userIds: [rafa.id] });
    const gone = await phone(mac, f.owner.id, "Old phone", { mode: "everyone" });
    await add(rafa.id, row, lent);
    await add(rafa.id, row, gone);
    expect(await watching(rafa.id, row)).toEqual([
      [lent, true],
      [gone, true],
    ]);
    expect(await watching(ana.id, row)).toEqual([
      [lent, false],
      [gone, true],
    ]);
    expect(await watching(f.owner.id, row)).toEqual([
      [lent, true],
      [gone, true],
    ]);
    await f.db.update(schema.machinePhones).set({ deletedAt: new Date() }).where(eq(schema.machinePhones.id, gone));
    expect(await watching(ana.id, row)).toEqual([[lent, false]]);
  });

  test("its agent's turn names each phone and whether a build made in the worktree reaches it", async () => {
    const { mac, row } = await sessionWithAna();
    const brief = () => codeSessionDevicesBrief(f.db, f.org.id, row.channelId, f.agent.id);
    expect(await brief()).toStartWith("# This session's phones\nNone yet.");
    const box = await pairedComputer(f, "Box");
    const pixel = await phone(mac, f.owner.id, "Pixel", { mode: "everyone" });
    const tablet = await phone(box, f.owner.id, "Tablet", { mode: "everyone" });
    await add(f.owner.id, row, pixel);
    expect(await brief()).toContain('- "Pixel": an Android phone on this session\'s computer.');
    expect(await brief()).toContain("With one phone here, leave `phone` out of the phone tools.");
    await add(f.owner.id, row, tablet);
    const two = await brief();
    expect(two).toContain(
      '- "Tablet": an Android phone on "Box", not this session\'s computer: a build made in this worktree isn\'t there.',
    );
    expect(two).not.toContain("leave `phone` out");
    expect(await codeSessionDevicesBrief(f.db, f.org.id, row.channelId, crypto.randomUUID())).toBeNull();
    await f.db.update(schema.codeSessions).set({ archivedAt: new Date() }).where(eq(schema.codeSessions.id, row.id));
    expect(await brief()).toBeNull();
  });
});
