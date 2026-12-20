import { expect, test } from "bun:test";
import { createNativeTracker, forgetNativeVisitor, type NativeKey, type NativeStorage } from "../src/native";
import { settle, testClock, testServer } from "./helpers";

function phone() {
  const map = new Map<NativeKey, string>();
  const storage: NativeStorage = {
    read: (key) => map.get(key) ?? null,
    write: (key, value) => {
      if (value === null) map.delete(key);
      else map.set(key, value);
    },
  };
  const clock = testClock();
  const server = testServer();
  const make = () =>
    createNativeTracker({
      send: server.send,
      storage,
      device: {
        platform: "ios",
        osVersion: "26.1",
        appVersion: "0.1.14",
        deviceModel: "iPhone 16",
        screen: () => ({ width: 402.5, height: 874 }),
      },
      flushEveryMs: 0,
      ...clock,
    });
  const queue = () => JSON.parse(map.get("queue") ?? "[]") as { call: string; tries: number }[];
  return { map, storage, clock, server, make, queue };
}

test("a screen view says the phone and the app, and keeps its visitor across launches", () => {
  const { map, clock, server, make } = phone();
  make().view("/c/[channelId]");
  clock.advance(300);
  expect(server.of("e")[0]).toEqual({
    visitorId: map.get("visitor") as string,
    sessionId: map.get("session") as string,
    pageViewId: expect.any(String),
    path: "/c/[channelId]",
    title: "/c/[channelId]",
    referrer: "",
    queryString: "",
    screenWidth: 403,
    screenHeight: 874,
    platform: "ios",
    osVersion: "26.1",
    appVersion: "0.1.14",
    deviceModel: "iPhone 16",
  });
  make().view("/home");
  clock.advance(300);
  expect(server.of("e")[1]?.visitorId).toBe(server.of("e")[0]?.visitorId as string);
});

test("offline, calls wait on the phone and go when it's back; one that keeps failing is dropped", async () => {
  const { clock, server, make, queue } = phone();
  const tracker = make();
  server.fail = true;
  tracker.view("/home");
  clock.advance(300);
  tracker.track("onboarding_started");
  await settle();
  expect(queue().map((q) => q.call)).toEqual(["e", "ce"]);

  server.fail = false;
  await tracker.flushQueue();
  expect(server.sent.map((s) => s.call)).toEqual(["e", "ce"]);
  expect(queue()).toEqual([]);

  server.fail = true;
  tracker.track("onboarding_finished");
  await settle();
  for (let i = 0; i < 3; i++) await tracker.flushQueue();
  expect(queue().map((q) => q.tries)).toEqual([3]);
  await tracker.flushQueue();
  expect(queue()).toEqual([]);
});

test("who is signed in never waits: it's said again on the next launch", async () => {
  const { server, make, queue } = phone();
  server.fail = true;
  make().identify();
  await settle();
  expect(queue()).toEqual([]);
});

test("reset and stop drop what waited", async () => {
  const { clock, server, make, queue, map } = phone();
  const tracker = make();
  server.fail = true;
  tracker.view("/home");
  clock.advance(300);
  await settle();
  const visitor = map.get("visitor");
  tracker.reset();
  expect(queue()).toEqual([]);
  expect(map.get("visitor")).not.toBe(visitor as string);

  tracker.view("/home");
  clock.advance(300);
  await settle();
  expect(queue()).toHaveLength(1);
  tracker.stop();
  expect(queue()).toEqual([]);
});

test("forgotten: nothing of the visitor stays on the phone", () => {
  const { clock, make, map, storage } = phone();
  const tracker = make();
  tracker.view("/home");
  clock.advance(300);
  expect(map.get("visitor")).toBeString();
  tracker.stop();
  forgetNativeVisitor(storage);
  expect(map.size).toBe(0);
});
