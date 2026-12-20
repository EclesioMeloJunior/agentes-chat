import { afterEach, describe, expect, test } from "bun:test";
import { STREAM_CLOSE, userTopic } from "@agenteschat/adapters";
import { and, eq, schema } from "@agenteschat/db";
import {
  authorizePhoneStream,
  CODE_SESSION_DEVICES_MAX,
  changeSessionDevices,
  codeSessionContext,
  codeSessionDevicesBrief,
  codeSessionDevicesView,
  decideDeviceAccess,
  endCodeSessionConsent,
  expireCodeSessionRequests,
  insertMessage,
  joinCodeSessionDevice,
  listDevices,
  type MachineCaller,
  machineRule,
  mayUseDevice,
  phoneRule,
  recheckPhoneStream,
  sessionAllows,
  sessionDevicesOf,
  sessionShowsPhone,
  shownDevices,
  stopPhone,
} from "../src";
import { addMember, type Fixture, setup } from "./fixtures";
import { pairMachine, RUNNER } from "./machine-fixtures";

/**
 * A code session's phones (ADR 0215 §18): which phones it shows and who added each, the consent asked in it (for its
 * agent to use a device there and its people to watch it), and how both stay apart from a person's own permissions.
 */

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const deps = () => ({ db: f.db, pubsub: f.pubsub });
const DAY = 24 * 3600_000;

/**
 * Ana's agent @dev on its own computer ("Build box"), Sam with his MacBook and its phones (only Sam's, by default),
 * and Rui, a member. The session is Dev's, on Build box, with Ana and Rui in its conversation.
 */
async function world() {
  f = await setup();
  const sam = await addMember(f.db, f.org.id, "member", "Sam");
  const rui = await addMember(f.db, f.org.id, "member", "Rui");
  const box = (await pairMachine(deps(), f.owner.id, f.org.id, { name: "Build box", ...RUNNER })).machineId;
  const mac = (await pairMachine(deps(), sam.id, f.org.id, { name: "Sam's MacBook", ...RUNNER, os: "darwin" }))
    .machineId;
  await f.db.update(schema.agents).set({ machineId: box }).where(eq(schema.agents.id, f.agent.id));
  let serial = 0;
  const phone = async (name: string, values: Partial<typeof schema.machinePhones.$inferInsert> = {}) => {
    const [row] = await f.db
      .insert(schema.machinePhones)
      .values({
        orgId: f.org.id,
        machineId: mac,
        platform: "android",
        serial: `R5CT${++serial}`,
        name,
        model: name,
        ownerUserId: sam.id,
        lastSeenAt: new Date(),
        ...values,
      })
      .returning();
    if (!row) throw new Error("no phone");
    return row;
  };
  return { sam, rui, box, mac, phone };
}
type World = Awaited<ReturnType<typeof world>>;

/** Dev's code session on `machineId`, with `people` (and the owner) in its conversation. */
async function codeSession(machineId: string | null, people: string[] = []) {
  const [channel] = await f.db
    .insert(schema.channels)
    .values({
      orgId: f.org.id,
      name: `code-${crypto.randomUUID().slice(0, 8)}`,
      kind: "code",
      visibility: "private",
      createdByUserId: f.owner.id,
    })
    .returning();
  const channelId = channel?.id ?? "";
  const root = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId,
    author: { type: "person", userId: f.owner.id },
    body: "Code session",
  });
  await f.db
    .insert(schema.channelMembers)
    .values([
      ...[...new Set([f.owner.id, ...people])].map((userId) => ({ orgId: f.org.id, channelId, userId })),
      { orgId: f.org.id, channelId, agentId: f.agent.id, autoReply: true },
    ]);
  const [row] = await f.db
    .insert(schema.codeSessions)
    .values({
      orgId: f.org.id,
      channelId,
      rootMessageId: root.id,
      agentId: f.agent.id,
      machineId,
      repo: "acme/app",
      repoDir: "repos/acme/app",
      title: "Fix the login",
      branch: "agentes/dev/fix-login-1a2b",
      worktreePath: ".worktrees/c-1a2b3c4d",
      worktreeState: "ready",
      createdBy: f.owner.id,
    })
    .returning();
  if (!row) throw new Error("no session");
  return row;
}

const sessionRow = async (id: string) =>
  (await f.db.select().from(schema.codeSessions).where(eq(schema.codeSessions.id, id)))[0] as
    | typeof schema.codeSessions.$inferSelect
    | undefined;

/** A request asked of a device's owner, as the device tools leave it (`askDeviceOwner`), answered or not. */
async function request(
  w: World,
  values: Partial<typeof schema.deviceAccessRequests.$inferInsert> & { requesterUserId: string },
) {
  const [row] = await f.db
    .insert(schema.deviceAccessRequests)
    .values({ orgId: f.org.id, machineId: w.mac, expiresAt: new Date(Date.now() + DAY), ...values })
    .returning();
  if (!row) throw new Error("no request");
  return row;
}

const statusOf = async (id: string) =>
  (
    await f.db
      .select({ status: schema.deviceAccessRequests.status })
      .from(schema.deviceAccessRequests)
      .where(eq(schema.deviceAccessRequests.id, id))
  )[0]?.status;

/** The `code_session.updated` events `userId` hears. */
function heard(userId: string) {
  const events: string[] = [];
  f.pubsub.subscribe(userTopic(f.org.id, userId), (e) => {
    const event = e as { type: string; sessionId?: string };
    if (event.type === "code_session.updated") events.push(event.sessionId ?? "");
  });
  return events;
}

const rulesOf = async (w: World, phoneId: string) => {
  const [host] = await f.db.select().from(schema.machines).where(eq(schema.machines.id, w.mac));
  const [phone] = await f.db.select().from(schema.machinePhones).where(eq(schema.machinePhones.id, phoneId));
  if (!host || !phone) throw new Error("no device");
  return { computer: machineRule(host), phone: phoneRule(phone, machineRule(host)) };
};

describe("the phones a session shows", () => {
  test("every outcome of a change; only `devices` moves, never the session's place in the list", async () => {
    const w = await world();
    const s = await codeSession(w.box);
    const [p1, p2, p3, p4, p5] = await Promise.all(["A", "B", "C", "D", "E"].map((n) => w.phone(`Pixel ${n}`)));
    if (!p1 || !p2 || !p3 || !p4 || !p5) throw new Error("no phones");
    const before = (await sessionRow(s.id))?.updatedAt;
    const person = { type: "person" as const, id: f.owner.id };
    const agent = { type: "agent" as const, id: f.agent.id };
    const change = (c: Parameters<typeof changeSessionDevices>[3]) => changeSessionDevices(deps(), f.org.id, s.id, c);

    expect(await change({ add: p1.id, by: person })).toBe("added");
    expect(await change({ add: p1.id, by: agent })).toBe("there");
    expect(await change({ add: p2.id, by: agent })).toBe("added");
    expect((await sessionRow(s.id))?.devices).toEqual([
      { phoneId: p1.id, addedBy: person, at: expect.any(String) },
      { phoneId: p2.id, addedBy: agent, at: expect.any(String) },
    ]);

    // Taken out: kept, marked, and the agent doesn't bring it back by using it.
    expect(await change({ remove: p2.id, by: f.owner.id })).toBe("removed");
    expect(await change({ remove: p2.id, by: f.owner.id })).toBe("unchanged");
    expect(await change({ remove: p5.id, by: f.owner.id })).toBe("unchanged");
    expect(await change({ add: p2.id, by: agent })).toBe("removed");
    expect(await sessionDevicesOf(f.db, f.org.id, s.id)).toEqual({
      shown: [p1.id],
      removed: [p2.id],
      machineId: w.box,
    });
    const kept = (await sessionRow(s.id))?.devices ?? [];
    expect(kept[1]).toEqual({
      phoneId: p2.id,
      addedBy: agent,
      at: expect.any(String),
      removed: { by: f.owner.id, at: expect.any(String) },
    });
    expect(shownDevices(kept).map((d) => d.phoneId)).toEqual([p1.id]);
    // A person brings it back: no longer marked, now last.
    expect(await change({ add: p2.id, by: person })).toBe("added");
    expect((await sessionRow(s.id))?.devices.map((d) => [d.phoneId, d.removed ?? null])).toEqual([
      [p1.id, null],
      [p2.id, null],
    ]);

    // At most four: a fifth is `full`, until one of the four leaves the workspace (its entry then goes).
    expect(CODE_SESSION_DEVICES_MAX).toBe(4);
    expect(await change({ add: p3.id, by: agent })).toBe("added");
    expect(await change({ add: p4.id, by: agent })).toBe("added");
    expect(await change({ add: p5.id, by: person })).toBe("full");
    await change({ remove: p1.id, by: f.owner.id });
    expect(await change({ add: p5.id, by: agent })).toBe("added");
    // A removed entry stays out of the count: four shown again.
    expect(await change({ add: p1.id, by: person })).toBe("full");
    await f.db.update(schema.machinePhones).set({ deletedAt: new Date() }).where(eq(schema.machinePhones.id, p3.id));
    expect(await change({ add: p1.id, by: person })).toBe("added");
    expect((await sessionDevicesOf(f.db, f.org.id, s.id))?.shown).toEqual([p2.id, p4.id, p5.id, p1.id]);
    expect((await sessionRow(s.id))?.devices.map((d) => d.phoneId)).not.toContain(p3.id);
    expect((await sessionRow(s.id))?.updatedAt).toEqual(before as Date);

    // A closed session, or none: nothing changes.
    await f.db.update(schema.codeSessions).set({ archivedAt: new Date() }).where(eq(schema.codeSessions.id, s.id));
    expect(await change({ add: p3.id, by: person })).toBe("closed");
    expect(await change({ remove: p1.id, by: f.owner.id })).toBe("closed");
    expect(await sessionDevicesOf(f.db, f.org.id, s.id)).toBeNull();
    expect(await changeSessionDevices(deps(), f.org.id, crypto.randomUUID(), { add: p1.id, by: person })).toBe(
      "closed",
    );
  });

  test("a phone its own agent used joins its session and its people hear it; an agent called in adds none", async () => {
    const w = await world();
    const s = await codeSession(w.box, [w.rui.id]);
    const pixel = await w.phone("Pixel 8");
    const ana = heard(f.owner.id);
    const rui = heard(w.rui.id);
    const sam = heard(w.sam.id);
    const own = await codeSessionContext(f.db, f.org.id, s.channelId, f.agent.id);
    const ctx = { orgId: f.org.id, agentId: f.agent.id, channelId: s.channelId };
    expect(await joinCodeSessionDevice(deps(), { ...ctx, ...(own ? { codeSession: own } : {}) }, pixel.id)).toBe(
      "added",
    );
    expect(ana).toEqual([s.id]);
    expect(rui).toEqual([s.id]);
    // Sam owns the phone but isn't in the session.
    expect(sam).toEqual([]);
    expect(await joinCodeSessionDevice(deps(), { ...ctx, ...(own ? { codeSession: own } : {}) }, pixel.id)).toBe(
      "there",
    );
    expect(ana).toEqual([s.id]);
    // No session id: an agent called in, or a conversation that isn't a session's.
    expect(await joinCodeSessionDevice(deps(), { ...ctx, codeSession: { place: null } }, pixel.id)).toBeNull();
    expect(await joinCodeSessionDevice(deps(), ctx, pixel.id)).toBeNull();
  });

  test("each reader's view: the phones it shows still in the workspace, watch by their own permission or the session's", async () => {
    const w = await world();
    const s = await codeSession(w.box, [w.rui.id]);
    const pixel = await w.phone("Pixel 8");
    const gone = await w.phone("Old phone");
    const out = await w.phone("Tablet");
    const open = await w.phone("Shared phone", { audienceMode: "everyone" });
    const person = { type: "person" as const, id: f.owner.id };
    for (const p of [pixel, gone, out, open]) {
      await changeSessionDevices(deps(), f.org.id, s.id, { add: p.id, by: person });
    }
    await changeSessionDevices(deps(), f.org.id, s.id, { remove: out.id, by: f.owner.id });
    await f.db.update(schema.machinePhones).set({ deletedAt: new Date() }).where(eq(schema.machinePhones.id, gone.id));
    const row = (await sessionRow(s.id)) as typeof schema.codeSessions.$inferSelect;
    const view = (userId: string) => codeSessionDevicesView(f.db, userId, f.org.id, row);
    const watch = async (userId: string) => (await view(userId)).map((d) => [d.phoneId, d.watch]);

    expect(await view(w.rui.id)).toEqual([
      { phoneId: pixel.id, addedBy: person, at: expect.any(String), watch: false },
      { phoneId: open.id, addedBy: person, at: expect.any(String), watch: true },
    ]);
    // Sam's own phone: his to watch, whatever the session.
    expect(await watch(w.sam.id)).toEqual([
      [pixel.id, true],
      [open.id, true],
    ]);
    // A personal yes to someone else changes nothing for Rui.
    await request(w, { requesterUserId: f.owner.id, phoneId: pixel.id, status: "once" });
    expect(await watch(w.rui.id)).toEqual([
      [pixel.id, false],
      [open.id, true],
    ]);
    // The session's consent, whatever its expiry, lets everyone in it watch.
    await request(w, {
      requesterUserId: f.owner.id,
      phoneId: pixel.id,
      codeSessionId: s.id,
      status: "once",
      expiresAt: new Date(Date.now() - DAY),
    });
    expect(await watch(w.rui.id)).toEqual([
      [pixel.id, true],
      [open.id, true],
    ]);
    // Someone outside the workspace watches nothing.
    expect(await watch("user_nobody")).toEqual([
      [pixel.id, false],
      [open.id, false],
    ]);
    expect(await codeSessionDevicesView(f.db, w.rui.id, f.org.id, { id: s.id, devices: [] })).toEqual([]);
  });
});

/** What the brief says after its phone lines: build, install, open, show. */
const SHOW_A_CHANGE =
  "To show a change on a phone: build the app in this worktree with the project's own command, install that build with phone_install (its path as built, relative to this folder), open it with phone_launch, then show it working with phone_flow (record: true) or phone_screenshot. Each recording and screenshot shows in this session with your reply: say what you checked.";

describe("the session's phones in its agent's turn", () => {
  test("none, one, several and on another computer; nothing for another agent or a closed session", async () => {
    const w = await world();
    // The session works on Sam's MacBook, where its phones are.
    const s = await codeSession(w.mac);
    const brief = () => codeSessionDevicesBrief(f.db, f.org.id, s.channelId, f.agent.id);
    expect(await brief()).toBe(
      [
        "# This session's phones",
        "None yet. A phone you use here joins the session, and its screen shows beside the conversation to the people here who may see it.",
        SHOW_A_CHANGE,
      ].join("\n"),
    );
    const agent = { type: "agent" as const, id: f.agent.id };
    const add = (phoneId: string) => changeSessionDevices(deps(), f.org.id, s.id, { add: phoneId, by: agent });
    const pixel = await w.phone("Pixel 8");
    await add(pixel.id);
    expect(await brief()).toBe(
      [
        "# This session's phones",
        "These phones show in this session, beside the conversation, to the people here who may see their screens:",
        `- "Pixel 8": an Android phone on this session's computer.`,
        SHOW_A_CHANGE,
        "With one phone here, leave `phone` out of the phone tools.",
      ].join("\n"),
    );

    const sim = await w.phone("iPhone 16 Pro", { platform: "ios", kind: "simulator" });
    // On the agent's own computer, not the session's.
    const emulator = await w.phone("Pixel emulator", { kind: "emulator", machineId: w.box });
    const iphone = await w.phone("Sam's iPhone", { platform: "ios" });
    for (const p of [sim, emulator, iphone]) await add(p.id);
    // A phone whose computer left the workspace.
    const lab = (await pairMachine(deps(), f.owner.id, f.org.id, { name: "Lab", ...RUNNER })).machineId;
    await f.db.update(schema.machinePhones).set({ machineId: lab }).where(eq(schema.machinePhones.id, iphone.id));
    await f.db.update(schema.machines).set({ deletedAt: new Date() }).where(eq(schema.machines.id, lab));
    expect(await brief()).toBe(
      [
        "# This session's phones",
        "These phones show in this session, beside the conversation, to the people here who may see their screens:",
        `- "Pixel 8": an Android phone on this session's computer.`,
        `- "iPhone 16 Pro": an iPhone simulator on this session's computer.`,
        `- "Pixel emulator": an Android emulator on "Build box", not this session's computer: a build made in this worktree isn't there.`,
        `- "Sam's iPhone": an iPhone, not on this session's computer: a build made in this worktree isn't there.`,
        SHOW_A_CHANGE,
      ].join("\n"),
    );
    // Taken out, or gone from the workspace: not in the turn.
    await changeSessionDevices(deps(), f.org.id, s.id, { remove: sim.id, by: f.owner.id });
    await f.db
      .update(schema.machinePhones)
      .set({ deletedAt: new Date() })
      .where(eq(schema.machinePhones.id, emulator.id));
    expect(await brief()).not.toContain("iPhone 16 Pro");
    expect(await brief()).not.toContain("Pixel emulator");

    expect(await codeSessionDevicesBrief(f.db, f.org.id, s.channelId, crypto.randomUUID())).toBeNull();
    await f.db.update(schema.codeSessions).set({ archivedAt: new Date() }).where(eq(schema.codeSessions.id, s.id));
    expect(await brief()).toBeNull();
  });
});

describe("consent in a session and a person's own", () => {
  test("a phone's yes never lends its computer, and a session's yes is never a person's own", async () => {
    const w = await world();
    const s = await codeSession(w.box, [w.rui.id]);
    const pixel = await w.phone("Pixel 8");
    const other = await w.phone("Pixel 9");
    const rules = await rulesOf(w, pixel.id);
    const otherRules = await rulesOf(w, other.id);
    const may = (rule: typeof rules.phone) => mayUseDevice(f.db, f.org.id, w.rui.id, rule);

    // Rui's personal yes on the phone: the phone, never the Mac it is on.
    await request(w, { requesterUserId: w.rui.id, phoneId: pixel.id, status: "once" });
    expect(await may(rules.phone)).toBe(true);
    expect(await may(rules.computer)).toBe(false);
    // Asked in a session: that session's alone.
    await request(w, { requesterUserId: w.rui.id, phoneId: other.id, codeSessionId: s.id, status: "once" });
    await request(w, { requesterUserId: w.rui.id, phoneId: null, codeSessionId: s.id, status: "once" });
    expect(await may(otherRules.phone)).toBe(false);
    expect(await may(rules.computer)).toBe(false);
    expect(await sessionAllows(f.db, f.org.id, s.id, otherRules.phone)).toBe(true);
    expect(await sessionAllows(f.db, f.org.id, s.id, rules.computer)).toBe(true);
    // The personal yes isn't the session's.
    expect(await sessionAllows(f.db, f.org.id, s.id, rules.phone)).toBe(false);

    // The list says what Rui may use: his personal yes, not the session's.
    const list = await listDevices(f.db, f.org.id, w.rui.id);
    const mac = list.devices.find((d) => d.id === w.mac);
    expect(mac?.mayUse).toBe(false);
    expect(mac?.phones.map((p) => [p.name, p.mayUse])).toEqual([
      ["Pixel 8", true],
      ["Pixel 9", false],
    ]);
  });

  test("the session's consent: Allow for this session or Always, while it is open, whatever its expiry", async () => {
    const w = await world();
    const s = await codeSession(w.box);
    const later = await codeSession(w.box);
    const pixel = await w.phone("Pixel 8");
    const rules = await rulesOf(w, pixel.id);
    const allows = (sessionId = s.id, rule = rules.phone) => sessionAllows(f.db, f.org.id, sessionId, rule);
    const asked = await request(w, { requesterUserId: f.owner.id, phoneId: pixel.id, codeSessionId: s.id });
    expect(await allows()).toBe(false);
    for (const status of ["denied", "expired"]) {
      await f.db
        .update(schema.deviceAccessRequests)
        .set({ status })
        .where(eq(schema.deviceAccessRequests.id, asked.id));
      expect(await allows()).toBe(false);
    }
    await f.db
      .update(schema.deviceAccessRequests)
      .set({ status: "always", expiresAt: new Date(Date.now() - DAY) })
      .where(eq(schema.deviceAccessRequests.id, asked.id));
    expect(await allows()).toBe(true);
    // Only that session, and only the phone: the Mac has no row of its own here.
    expect(await allows(later.id)).toBe(false);
    expect(await allows(s.id, rules.computer)).toBe(false);
    // Over once the session closes.
    await f.db.update(schema.codeSessions).set({ archivedAt: new Date() }).where(eq(schema.codeSessions.id, s.id));
    expect(await allows()).toBe(false);
  });

  test("who the session shows a phone to: its conversation's members, while it shows it", async () => {
    const w = await world();
    const s = await codeSession(w.box, [w.rui.id]);
    const pixel = await w.phone("Pixel 8");
    const shows = (userId: string) => sessionShowsPhone(f.db, f.org.id, userId, s.id, pixel.id);
    expect(await shows(w.rui.id)).toBe(false);
    await changeSessionDevices(deps(), f.org.id, s.id, { add: pixel.id, by: { type: "agent", id: f.agent.id } });
    expect(await shows(w.rui.id)).toBe(true);
    expect(await shows(w.sam.id)).toBe(false);
    await changeSessionDevices(deps(), f.org.id, s.id, { remove: pixel.id, by: f.owner.id });
    expect(await shows(w.rui.id)).toBe(false);
    await changeSessionDevices(deps(), f.org.id, s.id, { add: pixel.id, by: { type: "person", id: f.owner.id } });
    await f.db.update(schema.codeSessions).set({ archivedAt: new Date() }).where(eq(schema.codeSessions.id, s.id));
    expect(await shows(w.rui.id)).toBe(false);
  });

  test("the owner's answer names its session and tells the session's people; outside a session it names none", async () => {
    const w = await world();
    const s = await codeSession(w.box, [w.rui.id]);
    const pixel = await w.phone("Pixel 8");
    const rui = heard(w.rui.id);
    const inSession = await request(w, {
      requesterUserId: f.owner.id,
      phoneId: pixel.id,
      codeSessionId: s.id,
      agentId: f.agent.id,
    });
    expect(await decideDeviceAccess(deps(), w.sam.id, f.org.id, inSession.id, "once")).toEqual({
      status: "once",
      runId: null,
      machineId: w.mac,
      phoneId: pixel.id,
      codeSessionId: s.id,
    });
    expect(rui).toEqual([s.id]);
    const own = await request(w, { requesterUserId: w.rui.id, phoneId: pixel.id });
    expect(await decideDeviceAccess(deps(), w.sam.id, f.org.id, own.id, "no")).toMatchObject({
      status: "denied",
      codeSessionId: null,
    });
    expect(rui).toEqual([s.id]);
  });

  test("a session's consent ends when its owner takes the phone out, and its waiting requests when it closes", async () => {
    const w = await world();
    const s = await codeSession(w.box);
    const other = await codeSession(w.box);
    const pixel = await w.phone("Pixel 8");
    const tablet = await w.phone("Tablet");
    const once = await request(w, {
      requesterUserId: f.owner.id,
      phoneId: pixel.id,
      codeSessionId: s.id,
      status: "once",
    });
    const always = await request(w, {
      requesterUserId: w.rui.id,
      phoneId: pixel.id,
      codeSessionId: s.id,
      status: "always",
    });
    const pending = await request(w, { requesterUserId: f.owner.id, phoneId: pixel.id, codeSessionId: s.id });
    const tabletOnce = await request(w, {
      requesterUserId: f.owner.id,
      phoneId: tablet.id,
      codeSessionId: s.id,
      status: "once",
    });
    const elsewhere = await request(w, {
      requesterUserId: f.owner.id,
      phoneId: pixel.id,
      codeSessionId: other.id,
      status: "once",
    });
    const personal = await request(w, { requesterUserId: f.owner.id, phoneId: pixel.id, status: "once" });
    const otherPending = await request(w, { requesterUserId: f.owner.id, phoneId: tablet.id, codeSessionId: other.id });

    expect(await endCodeSessionConsent(deps(), f.org.id, s.id, pixel.id)).toBe(2);
    expect(
      await Promise.all([once, always, pending, tabletOnce, elsewhere, personal].map((r) => statusOf(r.id))),
    ).toEqual(["expired", "expired", "pending", "once", "once", "once"]);
    expect(await endCodeSessionConsent(deps(), f.org.id, s.id, pixel.id)).toBe(0);

    expect(await expireCodeSessionRequests(deps(), f.org.id, s.id)).toBe(1);
    expect(await statusOf(pending.id)).toBe("expired");
    expect(await statusOf(otherPending.id)).toBe("pending");
    expect(await statusOf(tabletOnce.id)).toBe("once");
  });
});

describe("watching a phone in a session", () => {
  test("the session's consent lets its readers watch a phone it shows; never control, never anyone else", async () => {
    const w = await world();
    const lia = await addMember(f.db, f.org.id, "member", "Lia");
    const s = await codeSession(w.box, [w.rui.id]);
    const pixel = await w.phone("Pixel 8");
    await f.db
      .update(schema.machines)
      .set({ online: true, lastSeenAt: new Date() })
      .where(eq(schema.machines.id, w.mac));
    const hub = { isLocal: (id: string) => id === w.mac };
    const input = (userId: string, mode: "watch" | "control", codeSessionId?: string) => ({
      userId,
      orgId: f.org.id,
      agentId: "",
      request: { kind: "phone" as const, mode, phoneId: pixel.id },
      ...(codeSessionId ? { codeSessionId } : {}),
    });
    const open = (userId: string, mode: "watch" | "control", codeSessionId?: string) =>
      authorizePhoneStream({ db: f.db, hub }, input(userId, mode, codeSessionId));
    const forbidden = { refused: STREAM_CLOSE.forbidden, reason: "forbidden" };

    // Only Sam's: nobody else watches, in the session or not, before the session may.
    expect(await open(w.rui.id, "watch")).toEqual(forbidden);
    expect(await open(w.rui.id, "watch", s.id)).toEqual(forbidden);
    const consent = await request(w, {
      requesterUserId: f.owner.id,
      phoneId: pixel.id,
      codeSessionId: s.id,
      status: "once",
    });
    // Allowed for the session, but the session doesn't show it.
    expect(await open(w.rui.id, "watch", s.id)).toEqual(forbidden);
    await changeSessionDevices(deps(), f.org.id, s.id, { add: pixel.id, by: { type: "agent", id: f.agent.id } });
    expect(await open(w.rui.id, "watch", s.id)).toMatchObject({ machineId: w.mac });
    // Watching only: control stays the person's own; nothing without the session's id; nobody outside it.
    expect(await open(w.rui.id, "control", s.id)).toEqual(forbidden);
    expect(await open(w.rui.id, "watch")).toEqual(forbidden);
    expect(await open(lia.id, "watch", s.id)).toEqual(forbidden);
    // Another session's consent is no consent here.
    const other = await codeSession(w.box, [w.rui.id]);
    await changeSessionDevices(deps(), f.org.id, other.id, { add: pixel.id, by: { type: "agent", id: f.agent.id } });
    expect(await open(w.rui.id, "watch", other.id)).toEqual(forbidden);

    // Every recheck reads it again: the consent ended, the stream ends.
    const stream = { ...input(w.rui.id, "watch", s.id), id: "s", machineId: w.mac } as never;
    expect(await recheckPhoneStream(f.db, stream)).toBeNull();
    await endCodeSessionConsent(deps(), f.org.id, s.id, pixel.id);
    expect(await statusOf(consent.id)).toBe("expired");
    expect(await recheckPhoneStream(f.db, stream)).toEqual(forbidden);
  });

  test("Stop by the phone's owner while the session's agent holds it ends the session's consent; by whom it works for, not", async () => {
    const w = await world();
    const s = await codeSession(w.box, [w.rui.id]);
    const pixel = await w.phone("Pixel 8");
    const trigger = await insertMessage(f.db, {
      orgId: f.org.id,
      channelId: s.channelId,
      author: { type: "person", userId: w.rui.id },
      body: "@dev test it on the phone",
    });
    const [run] = await f.db
      .insert(schema.agentRuns)
      .values({
        orgId: f.org.id,
        agentId: f.agent.id,
        channelId: s.channelId,
        threadRootId: trigger.id,
        triggerMessageId: trigger.id,
        trigger: "mention",
        hop: 1,
        status: "running",
        startedAt: new Date(),
      })
      .returning();
    const holder = { runId: run?.id ?? "", agentId: f.agent.id, userId: w.rui.id, since: new Date().toISOString() };
    const hold = () => f.db.update(schema.machinePhones).set({ holder }).where(eq(schema.machinePhones.id, pixel.id));
    const hub = { call: async () => ({ released: true }) } as unknown as Pick<MachineCaller, "call">;
    const consent = () =>
      request(w, { requesterUserId: f.owner.id, phoneId: pixel.id, codeSessionId: s.id, status: "once" });
    const ana = heard(f.owner.id);

    // Rui, whom the agent works for, takes the phone back: the session keeps its consent.
    const first = await consent();
    await hold();
    await stopPhone({ ...deps(), hub }, w.rui.id, f.org.id, pixel.id);
    expect(await statusOf(first.id)).toBe("once");
    expect(ana).toEqual([]);

    // Sam, its owner: the session's consent ends, and its people hear it.
    await hold();
    await stopPhone({ ...deps(), hub }, w.sam.id, f.org.id, pixel.id);
    expect(await statusOf(first.id)).toBe("expired");
    expect(ana).toEqual([s.id]);

    // Held by a run outside any session: nothing of the session's ends.
    const second = await consent();
    await f.db
      .update(schema.agentRuns)
      .set({ channelId: f.general.id })
      .where(and(eq(schema.agentRuns.id, run?.id ?? "")));
    await hold();
    await stopPhone({ ...deps(), hub }, w.sam.id, f.org.id, pixel.id);
    expect(await statusOf(second.id)).toBe("once");
  });
});
