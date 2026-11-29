import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  createHandler,
  NotConnectedError,
  PICTURE_MAX,
  type Picture,
  phoneDigits,
  QueueFullError,
  RateLimitedError,
  type Sessions,
  type SessionView,
} from "./http.ts";
import { createOutbox, LIMITS, type Outbox } from "./outbox.ts";

const GROUP = "120363025246125486@g.us";
const off: SessionView = { state: "off", qr: null, qrExpiresAt: null, account: null, reason: null };

function fakeSessions() {
  const open = new Set<string>();
  const slowed = new Set<string>();
  const sent: { id: string; to: string; text: string; picture?: Picture }[] = [];
  const reads: { id: string; group: string; after: string | null }[] = [];
  const sessions: Sessions = {
    view: (id) => (open.has(id) ? { ...off, state: "open", account: { phone: "5511999999999" } } : off),
    start: async (id) => ({ ...off, state: id === "pair" ? "qr" : "starting", qr: id === "pair" ? "data:x" : null }),
    send: async (id, to, text, picture) => {
      if (!open.has(id)) throw new NotConnectedError();
      sent.push(picture ? { id, to, text, picture } : { id, to, text });
      return { id: `m${sent.length}` };
    },
    logout: async (id) => {
      open.delete(id);
    },
    groups: async (id) => {
      if (!open.has(id)) throw new NotConnectedError();
      if (slowed.has(id)) throw new RateLimitedError(Date.now() + 90_000);
      if (id === "org-429") throw new Error("group.list iq failed (429: rate-overlimit)");
      return [{ id: GROUP, name: "Garimpei Casa", size: 12, adminsOnly: false }];
    },
    readGroup: async (id, group, after) => {
      if (!open.has(id)) throw new NotConnectedError();
      reads.push({ id, group, after });
      return { entries: [], cursor: "ab.3", more: false, since: "2026-11-27T00:00:00.000Z" };
    },
  };
  return { sessions, open, slowed, sent, reads };
}

describe("whatsapp sidecar http", () => {
  const fake = fakeSessions();
  let server: Server;
  let base = "";
  const call = (path: string, init: RequestInit = {}, key = "secret") =>
    fetch(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${key}`, ...init.headers } });

  beforeAll(async () => {
    // No pause between sends here: the pacing itself is outbox.test.ts's.
    const outbox = createOutbox(
      { state: (id) => fake.sessions.view(id).state, send: fake.sessions.send },
      {
        ...LIMITS,
        gapMs: 0,
        busyGapMs: 0,
        abusePerMinute: 1_000,
        abusePerHour: 1_000,
        abuseSameChatPerMinute: 1_000,
      },
    );
    server = createServer(createHandler(fake.sessions, "secret", outbox));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  test("health answers without the token, everything else asks for it", async () => {
    expect((await fetch(`${base}/health`)).status).toBe(200);
    expect((await call("/v1/sessions/org-1", {}, "wrong")).status).toBe(401);
    expect((await fetch(`${base}/v1/sessions/org-1`)).status).toBe(401);
  });

  test("a session's state, and its QR once started", async () => {
    expect(await (await call("/v1/sessions/org-1")).json()).toEqual(off);
    const started = await (await call("/v1/sessions/pair/start", { method: "POST" })).json();
    expect(started).toMatchObject({ state: "qr", qr: "data:x" });
  });

  test("an id that isn't one is refused", async () => {
    expect((await call("/v1/sessions/..%2Fetc")).status).toBe(400);
  });

  test("sends only on an open session, to a number, with words", async () => {
    const post = (id: string, body: unknown) =>
      call(`/v1/sessions/${id}/messages`, { method: "POST", body: JSON.stringify(body) });
    expect((await post("org-1", { to: "+55 11 99999-9999", text: "oi" })).status).toBe(409);
    fake.open.add("org-1");
    const ok = await post("org-1", { to: "+55 (11) 99999-9999", text: "oi" });
    expect(ok.status).toBe(200);
    expect(fake.sent.at(-1)).toEqual({ id: "org-1", to: "5511999999999", text: "oi" });
    expect((await post("org-1", { to: "123", text: "oi" })).status).toBe(400);
    expect((await post("org-1", { to: "5511999999999", text: " " })).status).toBe(400);
    expect((await post("org-1", { to: "5511999999999", text: "x".repeat(5000) })).status).toBe(400);
  });

  test("sends to a group by its address, never to a name or another kind of address", async () => {
    fake.open.add("org-3");
    const post = (to: string) =>
      call("/v1/sessions/org-3/messages", { method: "POST", body: JSON.stringify({ to, text: "oi" }) });
    expect((await post(GROUP)).status).toBe(200);
    expect(fake.sent.at(-1)).toEqual({ id: "org-3", to: GROUP, text: "oi" });
    expect((await post("5511999999999-1600000000@g.us")).status).toBe(200);
    expect((await post("Garimpei Casa")).status).toBe(400);
    expect((await post("120363025246125486@newsletter")).status).toBe(400);
    expect((await post("5511999999999@s.whatsapp.net")).status).toBe(400);
  });

  test("sends a JPEG or PNG picture, its words as an optional caption, and nothing that only claims to be one", async () => {
    fake.open.add("org-5");
    const post = (body: unknown) =>
      call("/v1/sessions/org-5/messages", { method: "POST", body: JSON.stringify({ to: GROUP, ...(body as object) }) });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

    expect((await post({ text: "a casa", image: { data: b64(png), mimetype: "image/png" } })).status).toBe(200);
    expect(fake.sent.at(-1)).toEqual({
      id: "org-5",
      to: GROUP,
      text: "a casa",
      picture: { bytes: png, mimetype: "image/png" },
    });
    expect((await post({ image: { data: b64(jpeg), mimetype: "image/jpeg" } })).status).toBe(200);
    expect(fake.sent.at(-1)).toMatchObject({ text: "", picture: { mimetype: "image/jpeg" } });

    const refused = async (body: unknown) => (await (await post(body)).json()) as { error: string };
    expect(await refused({ image: { data: b64(jpeg), mimetype: "image/png" } })).toEqual({ error: "invalid_image" });
    expect(await refused({ image: { data: b64(new TextEncoder().encode("<svg/>")), mimetype: "image/png" } })).toEqual({
      error: "invalid_image",
    });
    expect(await refused({ image: { data: "not base64!", mimetype: "image/jpeg" } })).toEqual({
      error: "invalid_image",
    });
    expect(await refused({ image: { data: b64(png), mimetype: "image/gif" } })).toEqual({ error: "invalid_image" });
    const big = new Uint8Array(PICTURE_MAX + 1);
    big.set(jpeg);
    expect((await post({ image: { data: b64(big), mimetype: "image/jpeg" } })).status).toBe(400);
    expect((await post({ text: 5, image: { data: b64(png), mimetype: "image/png" } })).status).toBe(400);
  });

  test("lists the phone's groups and reads one, only while it is linked", async () => {
    expect((await call("/v1/sessions/org-4/groups")).status).toBe(409);
    fake.open.add("org-4");
    expect(await (await call("/v1/sessions/org-4/groups")).json()).toEqual({
      groups: [{ id: GROUP, name: "Garimpei Casa", size: 12, adminsOnly: false }],
    });
    const read = await call(`/v1/sessions/org-4/groups/${encodeURIComponent(GROUP)}/messages?after=ab.2`);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ cursor: "ab.3", more: false });
    expect(fake.reads.at(-1)).toEqual({ id: "org-4", group: GROUP, after: "ab.2" });
    expect((await call("/v1/sessions/org-4/groups/not-a-group/messages")).status).toBe(400);
    expect((await call(`/v1/sessions/org-4/groups/${GROUP}/messages?after=x`)).status).toBe(400);
    expect((await call(`/v1/sessions/org-4/groups/${GROUP}/messages`, { method: "POST" })).status).toBe(405);
  });

  test("WhatsApp asking the phone to slow down reads as rate_limited with a retry-after, not as down", async () => {
    fake.open.add("org-5");
    fake.slowed.add("org-5");
    const slowed = await call("/v1/sessions/org-5/groups");
    expect(slowed.status).toBe(503);
    const wait = Number(slowed.headers.get("retry-after"));
    expect(wait).toBeGreaterThan(80);
    expect(wait).toBeLessThanOrEqual(90);
    expect(await slowed.json()).toEqual({ error: "rate_limited", retryAfter: wait });
    // zapo's own error, as WhatsApp words it, is read the same way.
    fake.open.add("org-429");
    const raw = await call("/v1/sessions/org-429/groups");
    expect(raw.status).toBe(503);
    expect(await raw.json()).toEqual({ error: "rate_limited", retryAfter: 60 });
  });

  test("logout", async () => {
    fake.open.add("org-2");
    expect((await call("/v1/sessions/org-2", { method: "DELETE" })).status).toBe(204);
    expect(fake.open.has("org-2")).toBe(false);
  });
});

test("a send still waiting its turn answers 202 with its place; a full queue 429; the queue's state has no words", async () => {
  const fake = fakeSessions();
  fake.open.add("org-1");
  let next: "queued" | "full" = "queued";
  const outbox: Outbox = {
    send: async () => {
      if (next === "full") throw new QueueFullError(120);
      return { status: "queued", ticket: "q1", position: 3, sendAfter: "2026-11-29T12:00:00.000Z", held: true };
    },
    status: () => ({ queued: 3, heldUntil: "2026-11-29T12:00:00.000Z", lastMinute: 21, lastHour: 21 }),
    drop: () => {},
  };
  const server = createServer(createHandler(fake.sessions, "", outbox));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = () =>
    fetch(`${base}/v1/sessions/org-1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ to: GROUP, text: "oi" }),
    });
  try {
    const queued = await send();
    expect(queued.status).toBe(202);
    expect(await queued.json()).toEqual({
      queued: true,
      ticket: "q1",
      position: 3,
      sendAfter: "2026-11-29T12:00:00.000Z",
      held: true,
    });
    next = "full";
    const full = await send();
    expect(full.status).toBe(429);
    expect(full.headers.get("retry-after")).toBe("120");
    expect(await full.json()).toEqual({ error: "queue_full", retryAfter: 120 });
    expect(await (await fetch(`${base}/v1/sessions/org-1/outbox`)).json()).toEqual({
      queued: 3,
      heldUntil: "2026-11-29T12:00:00.000Z",
      lastMinute: 21,
      lastHour: 21,
    });
  } finally {
    server.close();
  }
});

test("phoneDigits", () => {
  expect(phoneDigits("+1 (415) 555-0100")).toBe("14155550100");
  expect(phoneDigits("0011999")).toBeNull();
  expect(phoneDigits("55abc11999999999")).toBeNull();
});
