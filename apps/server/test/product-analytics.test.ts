import { afterEach, expect, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import { browser, createTestServer, signUp, type TestServer } from "./harness";

let t: TestServer;
afterEach(() => t.close());

type AuthConfig = { productAnalytics: { cookiePrefix: string; cookieDomain: string | null } | null };
type Me = { user: { id: string; email: string; productAnalytics: boolean } };

const COLLECTOR = {
  ANALYTICS_API_URL: "https://collector.example/v1/analytics",
  ANALYTICS_API_KEY: "collector-secret",
};

/** A collector that keeps each call and answers `i` with `identify`. */
function collector(identify: unknown = { visitorId: "visitor-kept-0001", resetSession: false }) {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    return url.endsWith("/t/i")
      ? Response.json(identify)
      : new Response(null, { status: 202, headers: { "content-type": "text/plain" } });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

/** Lets the calls forwarded without waiting reach the collector. */
const forwarded = () => new Promise((resolve) => setTimeout(resolve, 5));

const VIEW = {
  visitorId: "visitor-0001-aaaa",
  sessionId: "session-0001-aaaa",
  pageViewId: "view-0001-aaaa",
  path: "/org/$orgId/c/$channelId",
  hostname: "localhost",
  title: "/org/$orgId/c/$channelId",
  referrer: "https://news.example.net/post?token=abc",
  queryString: "?utm_source=ads&invite=secret",
  screenWidth: 1440,
  screenHeight: 900,
};

test("auth-config says whether the server collects and the cookies' names, never where nor its key", async () => {
  t = await createTestServer();
  expect(((await (await browser(t)("/api/app/auth-config")).json()) as AuthConfig).productAnalytics).toBeNull();
  await t.close();

  t = await createTestServer({ env: { ...COLLECTOR, ANALYTICS_COOKIE_DOMAIN: ".example.com" } });
  const text = await (await browser(t)("/api/app/auth-config")).text();
  expect((JSON.parse(text) as AuthConfig).productAnalytics).toEqual({
    cookiePrefix: "pa_",
    cookieDomain: ".example.com",
  });
  expect(text).not.toContain("collector");
});

test("analytics is on for a new account until the person turns it off, on every device", async () => {
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true" } });
  const bia = browser(t);
  await signUp(bia, "bia@example.com");
  expect(((await (await bia("/api/app/me")).json()) as Me).user.productAnalytics).toBe(true);

  expect((await bia("/api/app/me/product-analytics", { method: "PUT", json: { on: false } })).status).toBe(204);
  const phone = browser(t);
  await phone("/api/auth/sign-in/email", { json: { email: "bia@example.com", password: "correct horse battery" } });
  expect(((await (await phone("/api/app/me")).json()) as Me).user.productAnalytics).toBe(false);

  expect((await phone("/api/app/me/product-analytics", { method: "PUT", json: { on: true } })).status).toBe(204);
  expect(((await (await bia("/api/app/me")).json()) as Me).user.productAnalytics).toBe(true);
  expect((await bia("/api/app/me/product-analytics", { method: "PUT", json: { on: "no" } })).status).toBe(400);
  expect((await browser(t)("/api/app/me/product-analytics", { method: "PUT", json: { on: false } })).status).toBe(401);
});

test("a view goes on to the collector at once, with the visitor's address and agent, its query and referrer cut", async () => {
  const c = collector();
  t = await createTestServer({ env: COLLECTOR, analyticsFetch: c.fetchFn });
  const res = await browser(t)("/api/app/t/e", {
    json: VIEW,
    headers: { "user-agent": "Browser/1", "x-forwarded-for": "203.0.113.7" },
  });
  expect(res.status).toBe(202);
  await forwarded();
  expect(c.calls).toEqual([
    {
      url: "https://collector.example/v1/analytics/t/e",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer collector-secret",
        "x-visitor-ip": "203.0.113.7",
        "x-visitor-user-agent": "Browser/1",
      },
      body: { ...VIEW, referrer: "https://news.example.net/post", queryString: "?utm_source=ads" },
    },
  ]);
});

test("identify: the server says who is signed in, and hands back what the collector keeps", async () => {
  const c = collector({ visitorId: "visitor-kept-0001", resetSession: true, extra: "dropped" });
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true", ...COLLECTOR }, analyticsFetch: c.fetchFn });
  const bia = browser(t);
  await signUp(bia, "bia@example.com");
  const me = (await (await bia("/api/app/me")).json()) as Me;
  await t.db.update(schema.users).set({ locale: "pt-BR" }).where(eq(schema.users.id, me.user.id));

  const res = await bia("/api/app/t/i", { json: { visitorId: "visitor-0001-aaaa", email: "someone@else.example" } });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ visitorId: "visitor-kept-0001", resetSession: true });
  expect(c.calls.map((call) => call.body)).toEqual([
    {
      visitorId: "visitor-0001-aaaa",
      userId: me.user.id,
      email: "bia@example.com",
      metadata: { language: "pt-BR" },
    },
  ]);

  // Signed out: nobody to say.
  expect((await browser(t)("/api/app/t/i", { json: { visitorId: "visitor-0001-aaaa" } })).status).toBe(204);
  expect(c.calls).toHaveLength(1);
});

test("identify with the collector out of reach: the app goes on as it was", async () => {
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true", ...COLLECTOR } });
  const bia = browser(t);
  await signUp(bia, "bia@example.com");
  const res = await bia("/api/app/t/i", { json: { visitorId: "visitor-0001-aaaa" } });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({});
});

test("a person who turned it off: dropped, nothing forwarded", async () => {
  const c = collector();
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true", ...COLLECTOR }, analyticsFetch: c.fetchFn });
  const bia = browser(t);
  await signUp(bia, "bia@example.com");
  await bia("/api/app/me/product-analytics", { method: "PUT", json: { on: false } });
  expect((await bia("/api/app/t/e", { json: VIEW })).status).toBe(204);
  expect((await bia("/api/app/t/i", { json: { visitorId: "visitor-0001-aaaa" } })).status).toBe(204);
  await forwarded();
  expect(c.calls).toEqual([]);
});

test("only the list's events, small properties, and templates for paths and titles", async () => {
  const c = collector();
  t = await createTestServer({ env: COLLECTOR, analyticsFetch: c.fetchFn });
  const b = browser(t);
  const event = {
    visitorId: "visitor-0001-aaaa",
    sessionId: "session-0001-aaaa",
    eventName: "onboarding_area_picked",
    properties: { area: "sales" },
    path: "/onboarding/area",
    title: "/onboarding/area",
  };
  expect((await b("/api/app/t/ce", { json: event })).status).toBe(202);
  expect((await b("/api/app/t/ce", { json: { ...event, eventName: "anything_at_all" } })).status).toBe(400);
  expect((await b("/api/app/t/ce", { json: { ...event, properties: { note: "x".repeat(201) } } })).status).toBe(400);
  expect((await b("/api/app/t/e", { json: { ...VIEW, title: "Sales team · agentes" } })).status).toBe(400);
  expect((await b("/api/app/t/e", { json: { ...VIEW, path: "https://app.example.com/c/1" } })).status).toBe(400);
  expect((await b("/api/app/t/e", { json: { ...VIEW, visitorId: "<x>" } })).status).toBe(400);
  expect((await b("/api/app/t/b", { json: { pageViewId: "view-0001-aaaa", duration: 0 } })).status).toBe(400);
  expect((await b("/api/app/t/b", { json: { pageViewId: "view-0001-aaaa", duration: 42 } })).status).toBe(202);
  expect((await b("/api/app/t/h", { json: { visitorId: "visitor-0001-aaaa", sessionId: "s" } })).status).toBe(400);
  await forwarded();
  expect(c.calls.map((call) => call.url.split("/t/")[1])).toEqual(["ce", "b"]);
});

test("with no collector every call is dropped", async () => {
  t = await createTestServer();
  expect((await browser(t)("/api/app/t/e", { json: VIEW })).status).toBe(204);
});

test("a call from another site is refused", async () => {
  const c = collector();
  t = await createTestServer({ env: COLLECTOR, analyticsFetch: c.fetchFn });
  expect((await browser(t, "https://elsewhere.example")("/api/app/t/e", { json: VIEW })).status).toBe(403);
});
