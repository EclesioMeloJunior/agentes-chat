import { afterEach, expect, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import { enableProductEvents } from "@agenteschat/engine";
import { browser, createTestServer, signUp, type TestServer } from "./harness";

let t: TestServer;
afterEach(() => {
  enableProductEvents(false);
  return t.close();
});

type AuthConfig = {
  analytics: { cookiePrefix: string; cookieDomain: string | null; asks: boolean; scriptUrl: string | null } | null;
};
type Me = { user: { id: string; email: string; productAnalytics: boolean; productAnalyticsAsk: boolean } };

const COLLECTOR = {
  ANALYTICS_API_URL: "https://collector.example/v1/analytics",
  ANALYTICS_API_KEY: "collector-secret",
};

/** Where nobody has to ask first, as Cloudflare says it. */
const BR = { "cf-ipcountry": "BR" };
const DE = { "cf-ipcountry": "DE" };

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

test("auth-config says whether the server collects, the cookies' names and the page script's address, never where nor its key", async () => {
  t = await createTestServer();
  expect(((await (await browser(t)("/api/app/auth-config")).json()) as AuthConfig).analytics).toBeNull();
  await t.close();

  t = await createTestServer({ env: { ...COLLECTOR, ANALYTICS_COOKIE_DOMAIN: ".example.com" } });
  const text = await (await browser(t)("/api/app/auth-config")).text();
  expect((JSON.parse(text) as AuthConfig).analytics).toEqual({
    cookiePrefix: "pa_",
    cookieDomain: ".example.com",
    asks: true,
    scriptUrl: null,
  });
  expect(text).not.toContain("collector");
  await t.close();

  const script = "https://scripts.example/analytics.js";
  t = await createTestServer({ env: { ...COLLECTOR, ANALYTICS_WEB_SCRIPT_URL: script } });
  expect(((await (await browser(t)("/api/app/auth-config")).json()) as AuthConfig).analytics?.scriptUrl).toBe(script);
});

test("analytics is on for a new account until the person turns it off, on every device", async () => {
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true" } });
  const bia = browser(t);
  await signUp(bia, "bia@example.com");
  expect(((await (await bia("/api/app/me", { headers: BR })).json()) as Me).user.productAnalytics).toBe(true);

  expect((await bia("/api/app/me/product-analytics", { method: "PUT", json: { on: false } })).status).toBe(204);
  const phone = browser(t);
  await phone("/api/auth/sign-in/email", { json: { email: "bia@example.com", password: "correct horse battery" } });
  expect(((await (await phone("/api/app/me")).json()) as Me).user.productAnalytics).toBe(false);

  expect((await phone("/api/app/me/product-analytics", { method: "PUT", json: { on: true } })).status).toBe(204);
  expect(((await (await bia("/api/app/me", { headers: BR })).json()) as Me).user.productAnalytics).toBe(true);
  expect((await bia("/api/app/me/product-analytics", { method: "PUT", json: { on: "no" } })).status).toBe(400);
  expect((await browser(t)("/api/app/me/product-analytics", { method: "PUT", json: { on: false } })).status).toBe(401);
});

test("a view goes on to the collector at once, with the visitor's address and agent, its query and referrer cut", async () => {
  const c = collector();
  t = await createTestServer({ env: COLLECTOR, analyticsFetch: c.fetchFn });
  const res = await browser(t)("/api/app/t/e", {
    json: VIEW,
    headers: { ...BR, "user-agent": "Browser/1", "x-forwarded-for": "203.0.113.7" },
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

  const res = await bia("/api/app/t/i", {
    json: { visitorId: "visitor-0001-aaaa", email: "someone@else.example" },
    headers: BR,
  });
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
  expect((await browser(t)("/api/app/t/i", { json: { visitorId: "visitor-0001-aaaa" }, headers: BR })).status).toBe(
    204,
  );
  expect(c.calls).toHaveLength(1);
});

test("identify with the collector out of reach: the app goes on as it was", async () => {
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true", ...COLLECTOR } });
  const bia = browser(t);
  await signUp(bia, "bia@example.com");
  const res = await bia("/api/app/t/i", { json: { visitorId: "visitor-0001-aaaa" }, headers: BR });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({});
});

test("a person who turned it off: dropped, nothing forwarded", async () => {
  const c = collector();
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true", ...COLLECTOR }, analyticsFetch: c.fetchFn });
  const bia = browser(t);
  await signUp(bia, "bia@example.com");
  await bia("/api/app/me/product-analytics", { method: "PUT", json: { on: false } });
  expect((await bia("/api/app/t/e", { json: VIEW, headers: BR })).status).toBe(204);
  expect((await bia("/api/app/t/i", { json: { visitorId: "visitor-0001-aaaa" }, headers: BR })).status).toBe(204);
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
  expect((await b("/api/app/t/ce", { json: event, headers: BR })).status).toBe(202);
  expect((await b("/api/app/t/ce", { json: { ...event, eventName: "anything_at_all" } })).status).toBe(400);
  expect((await b("/api/app/t/ce", { json: { ...event, properties: { note: "x".repeat(201) } } })).status).toBe(400);
  expect((await b("/api/app/t/e", { json: { ...VIEW, title: "Sales team · agentes" } })).status).toBe(400);
  expect((await b("/api/app/t/e", { json: { ...VIEW, path: "https://app.example.com/c/1" } })).status).toBe(400);
  expect((await b("/api/app/t/e", { json: { ...VIEW, visitorId: "<x>" } })).status).toBe(400);
  expect((await b("/api/app/t/b", { json: { pageViewId: "view-0001-aaaa", duration: 0 } })).status).toBe(400);
  expect((await b("/api/app/t/b", { json: { pageViewId: "view-0001-aaaa", duration: 42 }, headers: BR })).status).toBe(
    202,
  );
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

test("where the law asks first, nothing goes before a yes, and the choice wins everywhere", async () => {
  const c = collector();
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true", ...COLLECTOR }, analyticsFetch: c.fetchFn });
  expect((await browser(t)("/api/app/t/e", { json: VIEW, headers: DE })).status).toBe(204);
  expect((await browser(t)("/api/app/t/e", { json: VIEW })).status).toBe(204);

  const bia = browser(t);
  await signUp(bia, "bia@example.com");
  const me = async (headers: Record<string, string>) => {
    const { user } = (await (await bia("/api/app/me", { headers })).json()) as Me;
    return { on: user.productAnalytics, ask: user.productAnalyticsAsk };
  };
  const view = async (headers: Record<string, string>) => (await bia("/api/app/t/e", { json: VIEW, headers })).status;
  const choose = (on: boolean) => bia("/api/app/me/product-analytics", { method: "PUT", json: { on }, headers: DE });

  expect([await me(DE), await view(DE)]).toEqual([{ on: false, ask: true }, 204]);
  expect([await me(BR), await view(BR)]).toEqual([{ on: true, ask: false }, 202]);
  // No choice was made there: back where the law asks, they are still asked.
  expect([await me(DE), await view(DE)]).toEqual([{ on: false, ask: true }, 204]);
  await choose(true);
  expect([await me(DE), await view(DE)]).toEqual([{ on: true, ask: false }, 202]);
  await choose(false);
  expect([await me(BR), await view(BR)]).toEqual([{ on: false, ask: false }, 204]);
  await forwarded();
  expect(c.calls).toHaveLength(2);
});

test("the account keeps whether it is asked first, from the sign-up on, for events no request is behind", async () => {
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true", ...COLLECTOR } });
  enableProductEvents();
  const bia = browser(t);
  const ask = async () => (await t.db.select({ ask: schema.users.productAnalyticsAsk }).from(schema.users))[0]?.ask;
  const json = { name: "Bia", email: "bia@example.com", password: "correct horse battery" };
  expect((await bia("/api/auth/sign-up/email", { json, headers: BR })).status).toBe(200);
  expect(await ask()).toBe(false);
  await bia("/api/app/me", { headers: DE });
  expect(await ask()).toBe(true);
});
