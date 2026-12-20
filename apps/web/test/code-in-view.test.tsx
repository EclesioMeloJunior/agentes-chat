import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { act, cleanup, renderHook } from "@testing-library/react";
import { useInView, useScreenHeld } from "@/components/code/in-view";

/** An IntersectionObserver the test answers for (the DOM in tests never does). */
class FakeObserver {
  static all: FakeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(
    readonly callback: (entries: { isIntersecting: boolean }[]) => void,
    readonly options: { root: Element | null; threshold: number },
  ) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.observed.push(el);
  }
  disconnect() {
    this.disconnected = true;
  }
  say(isIntersecting: boolean) {
    act(() => this.callback([{ isIntersecting }]));
  }
}

const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

let visibility: DocumentVisibilityState = "visible";
const setVisibility = (v: DocumentVisibilityState) => {
  visibility = v;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
};

const saved = (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
beforeEach(() => {
  FakeObserver.all = [];
  visibility = "visible";
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = FakeObserver;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
});
afterEach(() => {
  cleanup();
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = saved;
  document.body.innerHTML = "";
});

const GRACE = 30;

describe("useInView", () => {
  test("true at once, watched against the overview's scroller", () => {
    const el = document.createElement("div");
    const root = document.createElement("div");
    const { result } = renderHook(() => useInView(el, root, { graceMs: GRACE }));
    expect(result.current).toBe(true);
    const [watch] = FakeObserver.all;
    expect(watch?.observed).toEqual([el]);
    expect(watch?.options).toEqual({ root, threshold: 0 });
  });

  test("false only after the grace out of view; back in view before it ends drops nothing", async () => {
    const el = document.createElement("div");
    const { result } = renderHook(() => useInView(el, null, { graceMs: GRACE }));
    const watch = FakeObserver.all[0] as FakeObserver;
    watch.say(false);
    expect(result.current).toBe(true);
    await wait(GRACE / 3);
    watch.say(true);
    await wait(GRACE * 2);
    expect(result.current).toBe(true);
    watch.say(false);
    await wait(GRACE * 2);
    expect(result.current).toBe(false);
    watch.say(true);
    expect(result.current).toBe(true);
  });

  test("a hidden page counts as out of view after the grace; shown again, in view at once", async () => {
    const el = document.createElement("div");
    const { result } = renderHook(() => useInView(el, null, { graceMs: GRACE }));
    setVisibility("hidden");
    expect(result.current).toBe(true);
    await wait(GRACE * 2);
    expect(result.current).toBe(false);
    setVisibility("visible");
    expect(result.current).toBe(true);
  });

  test("never false while held", async () => {
    const el = document.createElement("div");
    const { result, rerender } = renderHook(({ hold }) => useInView(el, null, { graceMs: GRACE, hold }), {
      initialProps: { hold: true },
    });
    (FakeObserver.all[0] as FakeObserver).say(false);
    await wait(GRACE * 2);
    expect(result.current).toBe(true);
    rerender({ hold: false });
    expect(result.current).toBe(false);
  });

  test("no element, or nothing that tells: always true; unmounting stops watching", async () => {
    const { result } = renderHook(() => useInView(null, null, { graceMs: GRACE }));
    expect(result.current).toBe(true);
    expect(FakeObserver.all).toHaveLength(0);

    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = undefined;
    const el = document.createElement("div");
    const untold = renderHook(() => useInView(el, null, { graceMs: GRACE }));
    expect(untold.result.current).toBe(true);
    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = FakeObserver;

    const watched = renderHook(() => useInView(el, null, { graceMs: GRACE }));
    const watch = FakeObserver.all[0] as FakeObserver;
    watch.say(false);
    watched.unmount();
    expect(watch.disconnected).toBe(true);
    // The grace that was running ends with it: nothing is set after unmounting.
    await wait(GRACE * 2);
  });
});

describe("useScreenHeld", () => {
  let fullScreen: Element | null = null;
  beforeEach(() => {
    fullScreen = null;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fullScreen });
  });

  test("held while a stage inside says this person controls it", async () => {
    const el = document.createElement("div");
    const stage = document.createElement("div");
    el.append(stage);
    document.body.append(el);
    const { result } = renderHook(() => useScreenHeld(el));
    expect(result.current).toBe(false);
    stage.setAttribute("data-control", "");
    await wait(10);
    expect(result.current).toBe(true);
    stage.removeAttribute("data-control");
    await wait(10);
    expect(result.current).toBe(false);
  });

  test("held while something inside is in full screen, not something elsewhere", () => {
    const el = document.createElement("div");
    const inside = document.createElement("div");
    el.append(inside);
    const elsewhere = document.createElement("div");
    document.body.append(el, elsewhere);
    const { result } = renderHook(() => useScreenHeld(el));
    fullScreen = elsewhere;
    act(() => {
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    expect(result.current).toBe(false);
    fullScreen = inside;
    act(() => {
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    expect(result.current).toBe(true);
  });

  test("a stage that fills the window by itself is always held; no element, never", () => {
    expect(renderHook(() => useScreenHeld(null, true)).result.current).toBe(true);
    expect(renderHook(() => useScreenHeld(null)).result.current).toBe(false);
  });
});
