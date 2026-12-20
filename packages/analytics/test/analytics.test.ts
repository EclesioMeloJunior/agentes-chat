import { describe, expect, test } from "bun:test";
import { createAnalytics } from "../src/analytics";
import type { Tracker } from "../src/tracker";

function fakeTracker() {
  const calls: string[] = [];
  const tracker: Tracker = {
    view: (path) => void calls.push(`view ${path}`),
    track: (event) => void calls.push(`track ${event}`),
    identify: () => void calls.push("identify"),
    tap: () => undefined,
    hidden: () => undefined,
    shown: () => undefined,
    reset: () => void calls.push("reset"),
    flush: () => undefined,
    stop: () => void calls.push("stop"),
    visitorId: () => "visitor-0001",
  };
  return { tracker, calls };
}

/** `forget` where nothing is to be forgotten. */
const keep = () => {
  throw new Error("forgot the visitor");
};

describe("before the app knows", () => {
  test("calls wait, and go once a tracker runs", () => {
    const analytics = createAnalytics();
    const { tracker, calls } = fakeTracker();
    analytics.track("onboarding_started");
    analytics.view("/onboarding/purpose");
    analytics.settle({ collects: undefined, asks: false, person: null }, () => tracker, keep);
    expect(calls).toEqual([]);
    analytics.settle({ collects: true, asks: false, person: null }, () => tracker, keep);
    expect(calls).toEqual(["track onboarding_started", "view /onboarding/purpose"]);
  });

  test("calls are dropped where the server doesn't collect, and later ones do nothing", () => {
    const analytics = createAnalytics();
    let made = 0;
    analytics.track("onboarding_started");
    analytics.settle(
      { collects: false, asks: false, person: null },
      () => {
        made++;
        return fakeTracker().tracker;
      },
      keep,
    );
    analytics.track("onboarding_finished");
    expect(made).toBe(0);
    expect(analytics.tracker()).toBeNull();
  });
});

describe("who is signed in", () => {
  test("someone signing in is identified once; signing out starts a new visitor", () => {
    const analytics = createAnalytics();
    const { tracker, calls } = fakeTracker();
    const make = () => tracker;
    analytics.settle({ collects: true, asks: false, person: null }, make, keep);
    analytics.settle({ collects: true, asks: false, person: { id: "u1", allows: true, unasked: false } }, make, keep);
    analytics.settle({ collects: true, asks: false, person: { id: "u1", allows: true, unasked: false } }, make, keep);
    analytics.settle({ collects: true, asks: false, person: null }, make, keep);
    analytics.settle({ collects: true, asks: false, person: { id: "u2", allows: true, unasked: false } }, make, keep);
    expect(calls).toEqual(["identify", "reset", "identify"]);
  });

  test("another account at once: a new visitor, then identified", () => {
    const analytics = createAnalytics();
    const { tracker, calls } = fakeTracker();
    analytics.settle(
      { collects: true, asks: false, person: { id: "u1", allows: true, unasked: false } },
      () => tracker,
      keep,
    );
    analytics.settle(
      { collects: true, asks: false, person: { id: "u2", allows: true, unasked: false } },
      () => tracker,
      keep,
    );
    expect(calls).toEqual(["identify", "reset", "identify"]);
  });

  test("turned off: the tracker stops and the visitor is forgotten; on again: a new one, identified", () => {
    const analytics = createAnalytics();
    let forgot = 0;
    const forget = () => void forgot++;
    const first = fakeTracker();
    const second = fakeTracker();
    analytics.settle(
      { collects: true, asks: false, person: { id: "u1", allows: true, unasked: false } },
      () => first.tracker,
      forget,
    );
    analytics.settle(
      { collects: true, asks: false, person: { id: "u1", allows: false, unasked: false } },
      () => second.tracker,
      forget,
    );
    analytics.track("welcome_tour_done");
    expect(first.calls).toEqual(["identify", "stop"]);
    expect(forgot).toBe(1);
    analytics.settle(
      { collects: true, asks: false, person: { id: "u1", allows: true, unasked: false } },
      () => second.tracker,
      forget,
    );
    expect(second.calls).toEqual(["identify"]);
  });

  test("nothing runs while it isn't known who is signed in", () => {
    const analytics = createAnalytics();
    let made = 0;
    analytics.settle(
      { collects: true, asks: false, person: undefined },
      () => {
        made++;
        return fakeTracker().tracker;
      },
      keep,
    );
    expect(made).toBe(0);
  });
});

describe("where the law asks first", () => {
  const asks = true;
  const none = () => {
    throw new Error("made a tracker");
  };

  test("no tracker before a yes, and a website's visitor stays for it; then one runs, identified", () => {
    const analytics = createAnalytics();
    const { tracker, calls } = fakeTracker();
    analytics.view("/login");
    analytics.settle({ collects: true, asks, person: null }, none, keep);
    analytics.settle({ collects: true, asks, person: { id: "u1", allows: false, unasked: true } }, none, keep);
    analytics.settle({ collects: true, asks, person: { id: "u1", allows: true, unasked: false } }, () => tracker, keep);
    expect(calls).toEqual(["identify"]);
  });

  test("signing out stops the tracker and forgets the visitor; a no forgets it too", () => {
    const analytics = createAnalytics();
    const { tracker, calls } = fakeTracker();
    let forgot = 0;
    const forget = () => void forgot++;
    analytics.settle({ collects: true, asks, person: { id: "u1", allows: true, unasked: false } }, () => tracker, keep);
    analytics.settle({ collects: true, asks, person: null }, none, forget);
    expect(calls).toEqual(["identify", "stop"]);
    expect(forgot).toBe(1);
    analytics.settle({ collects: true, asks, person: { id: "u2", allows: false, unasked: false } }, none, forget);
    expect(forgot).toBe(2);
  });
});
