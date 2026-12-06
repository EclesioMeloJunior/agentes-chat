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

describe("before the app knows", () => {
  test("calls wait, and go once a tracker runs", () => {
    const analytics = createAnalytics();
    const { tracker, calls } = fakeTracker();
    analytics.track("onboarding_started");
    analytics.view("/onboarding/purpose");
    analytics.settle({ collects: undefined, person: null }, () => tracker);
    expect(calls).toEqual([]);
    analytics.settle({ collects: true, person: null }, () => tracker);
    expect(calls).toEqual(["track onboarding_started", "view /onboarding/purpose"]);
  });

  test("calls are dropped where the server doesn't collect, and later ones do nothing", () => {
    const analytics = createAnalytics();
    let made = 0;
    analytics.track("onboarding_started");
    analytics.settle({ collects: false, person: null }, () => {
      made++;
      return fakeTracker().tracker;
    });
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
    analytics.settle({ collects: true, person: null }, make);
    analytics.settle({ collects: true, person: { id: "u1", allows: true } }, make);
    analytics.settle({ collects: true, person: { id: "u1", allows: true } }, make);
    analytics.settle({ collects: true, person: null }, make);
    analytics.settle({ collects: true, person: { id: "u2", allows: true } }, make);
    expect(calls).toEqual(["identify", "reset", "identify"]);
  });

  test("another account at once: a new visitor, then identified", () => {
    const analytics = createAnalytics();
    const { tracker, calls } = fakeTracker();
    analytics.settle({ collects: true, person: { id: "u1", allows: true } }, () => tracker);
    analytics.settle({ collects: true, person: { id: "u2", allows: true } }, () => tracker);
    expect(calls).toEqual(["identify", "reset", "identify"]);
  });

  test("turned off: the tracker stops; on again: a new one, identified", () => {
    const analytics = createAnalytics();
    const first = fakeTracker();
    const second = fakeTracker();
    analytics.settle({ collects: true, person: { id: "u1", allows: true } }, () => first.tracker);
    analytics.settle({ collects: true, person: { id: "u1", allows: false } }, () => second.tracker);
    analytics.track("welcome_tour_done");
    expect(first.calls).toEqual(["identify", "stop"]);
    analytics.settle({ collects: true, person: { id: "u1", allows: true } }, () => second.tracker);
    expect(second.calls).toEqual(["identify"]);
  });

  test("nothing runs while it isn't known who is signed in", () => {
    const analytics = createAnalytics();
    let made = 0;
    analytics.settle({ collects: true, person: undefined }, () => {
      made++;
      return fakeTracker().tracker;
    });
    expect(made).toBe(0);
  });
});
