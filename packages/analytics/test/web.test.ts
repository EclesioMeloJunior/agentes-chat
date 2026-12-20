import { describe, expect, test } from "bun:test";
import { createWebTracker, forgetWebVisitor, type WebHost } from "../src/web";
import { testClock, testServer } from "./helpers";

/** A cookie jar as `document.cookie` behaves: set one at a time, read all as `a=1; b=2`; `max-age=0` removes. */
function cookieJar() {
  const jar = new Map<string, { value: string; attributes: string }>();
  return {
    jar,
    get cookie() {
      return [...jar].map(([name, c]) => `${name}=${c.value}`).join("; ");
    },
    set cookie(line: string) {
      const [pair = "", ...attributes] = line.split("; ");
      const at = pair.indexOf("=");
      const name = pair.slice(0, at);
      if (attributes.includes("max-age=0")) jar.delete(name);
      else jar.set(name, { value: pair.slice(at + 1), attributes: attributes.join("; ") });
    },
  };
}

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

function browser(address: string, referrer = "") {
  const url = new URL(address);
  const listeners = new Map<string, (() => void)[]>();
  const on = (type: string, fn: () => void) => listeners.set(type, [...(listeners.get(type) ?? []), fn]);
  const off = (type: string, fn: () => void) =>
    listeners.set(
      type,
      (listeners.get(type) ?? []).filter((f) => f !== fn),
    );
  const cookies = cookieJar();
  const document = {
    referrer,
    visibilityState: "visible",
    get cookie() {
      return cookies.cookie;
    },
    set cookie(line: string) {
      cookies.cookie = line;
    },
    addEventListener: (type: string, fn: () => void) => on(`document:${type}`, fn),
    removeEventListener: (type: string, fn: () => void) => off(`document:${type}`, fn),
  };
  const host: WebHost & {
    localStorage: ReturnType<typeof memoryStorage>;
    sessionStorage: ReturnType<typeof memoryStorage>;
  } = {
    location: { hostname: url.hostname, search: url.search, protocol: url.protocol },
    document,
    screen: { width: 1512, height: 982 },
    localStorage: memoryStorage(),
    sessionStorage: memoryStorage(),
    addEventListener: (type, fn) => on(type, fn),
    removeEventListener: (type, fn) => off(type, fn),
  };
  host.self = host;
  host.top = host;
  const fire = (type: string) => {
    for (const fn of listeners.get(type) ?? []) fn();
  };
  return { host, cookies, document, fire, listeners };
}

describe("on a shared domain", () => {
  test("continues the website's visitor, session, referrer and campaign from its cookies", () => {
    const { host, cookies } = browser("https://app.example.com/");
    cookies.cookie = "site_vid=website-visitor-1; path=/; domain=.example.com";
    cookies.cookie = "site_sid=website-session-1; path=/; domain=.example.com";
    cookies.cookie = `site_sts=${1_000_000 - 60_000}; path=/; domain=.example.com`;
    cookies.cookie = `site_ref=${encodeURIComponent("https://search.example.org/results?q=secret")}; path=/`;
    cookies.cookie = `site_utm=${encodeURIComponent(JSON.stringify({ s: "newsletter", c: "launch" }))}; path=/`;
    const clock = testClock();
    const server = testServer();
    const tracker = createWebTracker({
      send: server.send,
      prefix: "site_",
      cookieDomain: ".example.com",
      host,
      ...clock,
    });
    tracker?.view("/login");
    clock.advance(300);
    expect(server.of("e")[0]).toEqual({
      visitorId: "website-visitor-1",
      sessionId: "website-session-1",
      pageViewId: expect.any(String),
      path: "/login",
      title: "/login",
      hostname: "app.example.com",
      referrer: "https://search.example.org/results",
      queryString: "",
      screenWidth: 1512,
      screenHeight: 982,
      utmParams: { utm_source: "newsletter", utm_campaign: "launch" },
    });
    // The session's last moment moved, on the shared domain, for the website too.
    expect(cookies.jar.get("site_sts")).toEqual({
      value: String(1_000_000),
      attributes: "path=/; SameSite=Lax; domain=.example.com; max-age=1800; Secure",
    });
  });

  test("a first visit: a new visitor for a year, the referrer from outside without its query, the address's campaign", () => {
    const { host, cookies } = browser(
      "https://app.example.com/?utm_source=ads&utm_medium=cpc&token=abc",
      "https://news.example.net/post?id=7",
    );
    const clock = testClock();
    const server = testServer();
    const tracker = createWebTracker({
      send: server.send,
      prefix: "pa_",
      cookieDomain: ".example.com",
      host,
      ...clock,
    });
    tracker?.view("/");
    clock.advance(300);
    const view = server.of("e")[0];
    expect(view?.referrer).toBe("https://news.example.net/post");
    expect(view?.queryString).toBe("?utm_source=ads&utm_medium=cpc");
    expect(view?.utmParams).toEqual({ utm_source: "ads", utm_medium: "cpc" });
    expect(cookies.jar.get("pa_vid")?.value).toBe(view?.visitorId as string);
    expect(cookies.jar.get("pa_vid")?.attributes).toContain("max-age=31536000");
    expect(decodeURIComponent(cookies.jar.get("pa_ref")?.value ?? "")).toBe("https://news.example.net/post");
  });

  test("a referrer on the shared domain (the website) isn't one from outside", () => {
    const { host } = browser("https://app.example.com/", "https://www.example.com/pricing");
    const clock = testClock();
    const server = testServer();
    createWebTracker({ send: server.send, prefix: "pa_", cookieDomain: ".example.com", host, ...clock })?.view("/");
    clock.advance(300);
    expect(server.of("e")[0]?.referrer).toBe("");
  });

  test("reset: every cookie goes, and a new visitor is kept", () => {
    const { host, cookies } = browser("https://app.example.com/");
    const clock = testClock();
    const server = testServer();
    const tracker = createWebTracker({
      send: server.send,
      prefix: "pa_",
      cookieDomain: ".example.com",
      host,
      ...clock,
    });
    tracker?.view("/");
    clock.advance(300);
    const before = cookies.jar.get("pa_vid")?.value;
    tracker?.reset();
    expect(cookies.jar.get("pa_vid")?.value).not.toBe(before as string);
    expect(cookies.jar.has("pa_sid")).toBe(false);
    expect(cookies.jar.has("pa_ref")).toBe(false);
  });
});

describe("on its own", () => {
  test("keeps the visitor in local storage and the session in the tab's, and sets no cookie", () => {
    const { host, cookies } = browser("https://chat.example.com/", "https://chat.example.com/login");
    const clock = testClock();
    const server = testServer();
    createWebTracker({ send: server.send, prefix: "pa_", host, ...clock })?.view("/");
    clock.advance(300);
    const view = server.of("e")[0];
    expect(host.localStorage.map.get("pa_visitor_id")).toBe(view?.visitorId as string);
    expect(host.sessionStorage.map.get("pa_session_id")).toBe(view?.sessionId as string);
    expect(view?.referrer).toBe("");
    expect(cookies.jar.size).toBe(0);
  });
});

test("a cookie domain this site isn't under: the browser's storage instead", () => {
  const { host, cookies } = browser("https://localhost:5173/");
  const clock = testClock();
  const server = testServer();
  createWebTracker({ send: server.send, prefix: "pa_", cookieDomain: ".example.com", host, ...clock })?.view("/");
  clock.advance(300);
  expect(cookies.jar.size).toBe(0);
  expect(host.localStorage.map.get("pa_visitor_id")).toBe(server.of("e")[0]?.visitorId as string);
});

test("a hidden tab sends the view's duration with its clicks; listeners go when it stops", () => {
  const { host, document, fire, listeners } = browser("https://chat.example.com/");
  const clock = testClock();
  const server = testServer();
  const tracker = createWebTracker({ send: server.send, prefix: "pa_", host, ...clock });
  tracker?.view("/");
  clock.advance(300);
  fire("document:click");
  clock.advance(5000);
  document.visibilityState = "hidden";
  fire("document:visibilitychange");
  expect(server.of("b")).toEqual([{ pageViewId: server.of("e")[0]?.pageViewId as string, duration: 5, clickCount: 1 }]);
  tracker?.stop();
  expect([...listeners.values()].flat()).toHaveLength(0);
});

test("in a frame there is no tracker: the page around it tracks itself", () => {
  const { host } = browser("https://chat.example.com/");
  host.top = {};
  expect(createWebTracker({ send: testServer().send, prefix: "pa_", host })).toBeNull();
});

test("forgotten: every cookie and stored id goes, and nothing new is kept", () => {
  const { host, cookies } = browser("https://app.example.com/");
  const options = { prefix: "pa_", cookieDomain: ".example.com", host };
  const clock = testClock();
  const tracker = createWebTracker({ send: testServer().send, ...options, ...clock });
  tracker?.view("/");
  clock.advance(300);
  expect(cookies.jar.size).toBeGreaterThan(0);
  host.localStorage.setItem("pa_visitor_id", "visitor-0001");
  host.sessionStorage.setItem("pa_session_id", "session-0001");
  tracker?.stop();
  forgetWebVisitor(options);
  expect([cookies.jar.size, host.localStorage.map.size, host.sessionStorage.map.size]).toEqual([0, 0, 0]);
});

test("a browser that says Do Not Track or Global Privacy Control: no tracker, no cookie", () => {
  const { host, cookies } = browser("https://app.example.com/");
  const make = (navigator: WebHost["navigator"]) =>
    createWebTracker({
      send: testServer().send,
      prefix: "pa_",
      cookieDomain: ".example.com",
      host: Object.assign(host, { navigator }),
    });
  expect(make({ doNotTrack: "1" })).toBeNull();
  expect(make({ doNotTrack: null, globalPrivacyControl: true })).toBeNull();
  expect(cookies.jar.size).toBe(0);
  expect(make({ doNotTrack: "0", globalPrivacyControl: false })).not.toBeNull();
});
