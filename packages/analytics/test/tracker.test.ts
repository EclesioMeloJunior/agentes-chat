import { describe, expect, test } from "bun:test";
import type { AnalyticsEvent } from "../src/protocol";
import { createTracker, SESSION_TIMEOUT_MS, type TrackerHome } from "../src/tracker";
import { settle, testClock, testServer } from "./helpers";

function setup() {
  const clock = testClock();
  const server = testServer();
  const kept = { visitor: "visitor-0001", session: "session-0001", sessionAt: 0, sessions: 1, cleared: 0 };
  const home: TrackerHome = {
    send: server.send,
    visitor: () => kept.visitor,
    setVisitor: (id) => {
      kept.visitor = id;
    },
    session: (timeoutMs) => {
      if (kept.sessionAt && clock.now() - kept.sessionAt > timeoutMs) {
        kept.sessions++;
        kept.session = `session-000${kept.sessions}`;
      }
      kept.sessionAt = clock.now();
      return kept.session;
    },
    clearSession: () => {
      kept.cleared++;
    },
    resetVisitor: () => {
      kept.visitor = "visitor-0002";
      return kept.visitor;
    },
    viewFields: () => ({ referrer: "", queryString: "", screenWidth: 1440, screenHeight: 900 }),
    eventFields: () => ({ hostname: "app.example.com" }),
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  };
  return { clock, server, kept, tracker: createTracker(home) };
}

describe("views", () => {
  test("the first view goes after a moment, with the visitor, the session and the template as its title", () => {
    const { clock, server, tracker } = setup();
    tracker.view("/org/$orgId/c/$channelId");
    expect(server.sent).toHaveLength(0);
    clock.advance(300);
    expect(server.of("e")).toEqual([
      {
        visitorId: "visitor-0001",
        sessionId: "session-0001",
        pageViewId: expect.any(String),
        path: "/org/$orgId/c/$channelId",
        title: "/org/$orgId/c/$channelId",
        referrer: "",
        queryString: "",
        screenWidth: 1440,
        screenHeight: 900,
      },
    ]);
  });

  test("a view replaced within its moment never goes (a redirect, a screen passed through)", () => {
    const { clock, server, tracker } = setup();
    tracker.view("/");
    clock.advance(100);
    tracker.view("/login");
    clock.advance(999);
    expect(server.of("e")).toHaveLength(0);
    clock.advance(1);
    expect(server.of("e").map((e) => e.path)).toEqual(["/login"]);
  });

  test("the same view again is no new view", () => {
    const { clock, server, tracker } = setup();
    tracker.view("/settings", "Settings");
    clock.advance(300);
    tracker.view("/settings", "Settings");
    clock.advance(5000);
    expect(server.of("e")).toHaveLength(1);
    expect(server.of("e")[0]?.title).toBe("Settings");
  });

  test("a view's duration goes when the next starts, counted from when it was asked, with its clicks", () => {
    const { clock, server, tracker } = setup();
    tracker.view("/a");
    clock.advance(300);
    const first = server.of("e")[0]?.pageViewId;
    tracker.tap();
    tracker.tap();
    clock.advance(11_900);
    tracker.view("/b");
    expect(server.of("b")).toEqual([{ pageViewId: first as string, duration: 12, clickCount: 2 }]);
  });

  test("a view that never went has no duration", () => {
    const { clock, server, tracker } = setup();
    tracker.view("/a");
    clock.advance(200);
    tracker.view("/b");
    clock.advance(5000);
    tracker.view("/c");
    expect(server.of("b").map((b) => b.pageViewId)).toEqual([server.of("e")[0]?.pageViewId as string]);
  });

  test("a duration is at most an hour", () => {
    const { clock, server, tracker } = setup();
    tracker.view("/a");
    clock.advance(300);
    clock.advance(3 * 3600_000);
    tracker.flush();
    expect(server.of("b")[0]?.duration).toBe(3600);
  });
});

describe("events", () => {
  test("an event waits for the first view, then goes on it", () => {
    const { clock, server, tracker } = setup();
    tracker.track("onboarding_started");
    expect(server.sent).toHaveLength(0);
    tracker.view("/onboarding/purpose");
    clock.advance(300);
    expect(server.sent.map((s) => s.call)).toEqual(["e", "ce"]);
    expect(server.of("ce")[0]).toEqual({
      visitorId: "visitor-0001",
      sessionId: "session-0001",
      eventName: "onboarding_started",
      path: "/onboarding/purpose",
      title: "/onboarding/purpose",
      hostname: "app.example.com",
    });
  });

  test("an event sends the view still in its moment first, so the session starts with it", () => {
    const { clock, server, tracker } = setup();
    tracker.view("/a");
    clock.advance(300);
    tracker.view("/onboarding/area");
    tracker.track("onboarding_area_picked", { area: "sales" });
    expect(server.sent.map((s) => s.call)).toEqual(["e", "e", "ce"]);
    expect(server.of("ce")[0]).toMatchObject({ path: "/onboarding/area", properties: { area: "sales" } });
  });

  test("a name off the list is dropped", () => {
    const { clock, server, tracker } = setup();
    tracker.view("/a");
    clock.advance(300);
    tracker.track("someone_typed_this" as AnalyticsEvent);
    expect(server.of("ce")).toHaveLength(0);
  });
});

describe("identify", () => {
  test("the visitor the collector keeps replaces this one, on the view still waiting too", async () => {
    const { clock, server, kept, tracker } = setup();
    server.answer = { visitorId: "visitor-kept-elsewhere" };
    tracker.view("/a");
    tracker.identify();
    await settle();
    expect(server.of("i")).toEqual([{ visitorId: "visitor-0001" }]);
    expect(kept.visitor).toBe("visitor-kept-elsewhere");
    clock.advance(300);
    expect(server.of("e")[0]?.visitorId).toBe("visitor-kept-elsewhere");
    expect(tracker.visitorId()).toBe("visitor-kept-elsewhere");
  });

  test("a visit that was someone else's starts a session of its own, and its waiting view stays theirs", async () => {
    const { clock, server, kept, tracker } = setup();
    server.answer = { visitorId: "visitor-of-another", resetSession: true };
    tracker.view("/a");
    tracker.identify();
    await settle();
    expect(kept.cleared).toBe(1);
    clock.advance(300);
    expect(server.of("e")[0]?.visitorId).toBe("visitor-0001");
  });

  test("one identify at a time: the next goes after the first answered", async () => {
    const { server, tracker } = setup();
    server.answer = { visitorId: "visitor-0009" };
    tracker.identify();
    tracker.identify();
    tracker.identify();
    expect(server.of("i")).toHaveLength(1);
    await settle();
    await settle();
    expect(server.of("i")).toEqual([{ visitorId: "visitor-0001" }, { visitorId: "visitor-0009" }]);
  });

  test("an answer that isn't an id is ignored", async () => {
    const { server, kept, tracker } = setup();
    server.answer = { visitorId: "<script>" };
    tracker.identify();
    await settle();
    expect(kept.visitor).toBe("visitor-0001");
  });
});

describe("hidden and back", () => {
  test("hiding sends the duration; back after five minutes, a heartbeat", () => {
    const { clock, server, tracker } = setup();
    tracker.view("/a");
    clock.advance(300);
    clock.advance(4000);
    tracker.hidden();
    expect(server.of("b")).toHaveLength(1);
    clock.advance(6 * 60_000);
    tracker.shown();
    expect(server.of("h")).toEqual([{ visitorId: "visitor-0001", sessionId: "session-0001" }]);
  });

  test("back after a short while: nothing goes", () => {
    const { clock, server, tracker } = setup();
    tracker.view("/a");
    clock.advance(300);
    tracker.hidden();
    clock.advance(60_000);
    tracker.shown();
    expect(server.sent.map((s) => s.call)).toEqual(["e"]);
  });

  test("back after the session ended: the view goes again, in a new session", () => {
    const { clock, server, tracker } = setup();
    tracker.view("/a");
    clock.advance(300);
    tracker.hidden();
    clock.advance(SESSION_TIMEOUT_MS + 1000);
    tracker.shown();
    clock.advance(1000);
    expect(server.of("e").map((e) => [e.path, e.sessionId])).toEqual([
      ["/a", "session-0001"],
      ["/a", "session-0002"],
    ]);
  });
});

test("signed out while an identify was on its way: its answer doesn't bring that person's visitor back", async () => {
  const { server, kept, tracker } = setup();
  server.answer = { visitorId: "visitor-of-who-left" };
  tracker.identify();
  tracker.reset();
  const fresh = tracker.visitorId();
  await settle();
  expect([tracker.visitorId(), kept.visitor]).toEqual([fresh, fresh]);
});

test("reset: a new visitor, and its events wait for its first view", () => {
  const { clock, server, tracker } = setup();
  tracker.view("/a");
  clock.advance(300);
  tracker.reset();
  tracker.track("welcome_tour_done");
  expect(server.of("ce")).toHaveLength(0);
  tracker.view("/a");
  clock.advance(300);
  expect(server.of("e").at(-1)?.visitorId).toBe("visitor-0002");
  expect(server.of("ce")[0]?.visitorId).toBe("visitor-0002");
});

test("stopped: nothing more goes, not even what waited", () => {
  const { clock, server, tracker } = setup();
  tracker.track("onboarding_started");
  tracker.view("/a");
  tracker.stop();
  clock.advance(5000);
  tracker.view("/b");
  tracker.identify();
  tracker.flush();
  expect(server.sent).toHaveLength(0);
});
