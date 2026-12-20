import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { markFrom, morph } from "@/components/computer/morph";

/** The page as the helper sees it: an engine with view transitions or without. */
type Doc = { startViewTransition?: (update: () => void) => { finished: Promise<void> } };
const root = () => document.documentElement;
/** The page's document, attached before each test (`setupDom`). */
const doc = () => document as unknown as Doc;
let realMatch: typeof window.matchMedia;

beforeAll(() => {
  realMatch = globalThis.matchMedia;
});

/** The person asked for less motion, or not (the page's global `matchMedia`, which the helper reads). */
function motion(less: boolean) {
  globalThis.matchMedia = ((query: string) => ({
    matches: less && query.includes("reduce"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
}

/** An engine with view transitions that runs the change at once and ends when `end` is called. */
function transitions(log: string[]) {
  let end = () => {};
  doc().startViewTransition = (update: () => void) => {
    log.push(`start ${root().dataset.cmpMorph}`);
    update();
    return { finished: new Promise<void>((resolve) => (end = resolve)) };
  };
  return () => end();
}

afterEach(() => {
  globalThis.matchMedia = realMatch;
  delete doc().startViewTransition;
  delete root().dataset.cmpMorph;
  delete root().dataset.cmpEnter;
});

describe("the full screen's movement (morph.ts, ADR 0058 §19)", () => {
  test("names its parts only while it runs: what it starts from, the change, what it ends on, then nothing", async () => {
    motion(false);
    const log: string[] = [];
    const end = transitions(log);
    morph("grow", () => log.push("update"), {
      before: () => log.push(`before ${root().dataset.cmpMorph}`),
      after: () => log.push("after"),
      done: () => log.push("done"),
    });
    expect(log).toEqual(["before grow", "start grow", "update", "after"]);
    expect(root().dataset.cmpMorph).toBe("grow");
    end();
    await Promise.resolve();
    await Promise.resolve();
    expect(log.at(-1)).toBe("done");
    expect(root().dataset.cmpMorph).toBeUndefined();
  });

  test("a movement started over another one keeps the newer one's mark when the older ends", async () => {
    motion(false);
    const log: string[] = [];
    const first = transitions(log);
    morph("open", () => {});
    const second = transitions(log);
    morph("close", () => {});
    first();
    await Promise.resolve();
    await Promise.resolve();
    expect(root().dataset.cmpMorph).toBe("close");
    second();
    await Promise.resolve();
    await Promise.resolve();
    expect(root().dataset.cmpMorph).toBeUndefined();
  });

  test("with less motion asked the change is at once: no transition, and nothing comes in by itself", () => {
    motion(true);
    const log: string[] = [];
    transitions(log);
    morph("open", () => log.push("update"), { before: () => log.push("before"), done: () => log.push("done") });
    expect(log).toEqual(["update", "done"]);
    expect(root().dataset.cmpMorph).toBeUndefined();
    expect(root().dataset.cmpEnter).toBeUndefined();
  });

  test("an engine without view transitions changes at once, the dock still coming in, and only when it arrives", async () => {
    motion(false);
    const log: string[] = [];
    morph("grow", () => log.push("update"), { done: () => log.push("done") });
    expect(log).toEqual(["update", "done"]);
    expect(root().dataset.cmpEnter).toBe("grow");
    await new Promise((r) => setTimeout(r, 450));
    expect(root().dataset.cmpEnter).toBeUndefined();
    for (const leaving of ["close", "shrink"] as const) {
      morph(leaving, () => {});
      expect(root().dataset.cmpEnter).toBeUndefined();
    }
  });

  test("an engine that refuses the transition gets the change alone, and the mark goes", () => {
    motion(false);
    const log: string[] = [];
    doc().startViewTransition = () => {
      throw new Error("refused");
    };
    morph("close", () => log.push("update"), { done: () => log.push("done") });
    expect(log).toEqual(["update", "done"]);
    expect(root().dataset.cmpMorph).toBeUndefined();
  });

  test("a card is the frame that grows, or itself left behind, and unmarked once it ended", () => {
    const card = document.createElement("div");
    markFrom(card, "frame");
    expect(card.dataset.cmpFrom).toBe("frame");
    markFrom(card, "behind");
    expect(card.dataset.cmpFrom).toBe("behind");
    markFrom(card, null);
    expect(card.hasAttribute("data-cmp-from")).toBe(false);
    markFrom(null, "frame");
  });
});
