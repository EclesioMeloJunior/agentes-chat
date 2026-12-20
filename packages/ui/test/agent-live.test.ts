import { expect, test } from "bun:test";
import { addLiveAgent, type LiveAgent, liveAgentCount } from "../src/agent/live";
import { setupDom } from "../testing/dom";
import { canvasPage } from "../testing/frames";

setupDom();

test("an avatar resize visits only its box and the motion loop visits only faces on screen", () => {
  const page = canvasPage({ width: 36, height: 36, reduced: true });
  const matchMedia = globalThis.matchMedia;
  globalThis.matchMedia = window.matchMedia;
  let resize!: (entries: { target: HTMLElement }[]) => void;
  let see!: (entries: { target: HTMLElement; isIntersecting: boolean }[]) => void;
  globalThis.ResizeObserver = class {
    constructor(cb: typeof resize) {
      resize = cb;
    }
    observe() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver = class {
    constructor(cb: typeof see) {
      see = cb;
    }
    observe() {}
    unobserve() {}
  } as unknown as typeof IntersectionObserver;

  const stop: (() => void)[] = [];
  const boxes = Array.from({ length: 100 }, () => document.createElement("span"));
  const draws: number[] = [];
  const looks: number[] = [];
  let reads = 0;
  const add = (box: HTMLElement, id: number) => {
    const agent: LiveAgent = {
      get box() {
        reads++;
        return box;
      },
      canvas: {
        getContext: () => {
          draws.push(id);
          return null;
        },
      } as unknown as HTMLCanvasElement,
      look: () => {
        looks.push(id);
        return { state: "writing", seed: id };
      },
    };
    const remove = addLiveAgent(agent);
    stop.push(remove);
    return remove;
  };
  try {
    for (const [i, box] of boxes.entries()) {
      Object.defineProperty(box, "clientWidth", { value: 36 });
      add(box, i);
    }
    const box = boxes[0] as HTMLElement;
    reads = 0;
    resize(boxes.map((target) => ({ target })));
    expect(draws).toHaveLength(boxes.length);
    // Visiting all 100 registered avatars for each resized box would take 10,000 reads.
    expect(reads).toBeLessThan(5 * boxes.length);
    const removeTwin = add(box, 100);
    draws.length = 0;
    resize([{ target: box }]);
    expect(draws).toEqual([0, 100]);
    removeTwin();

    reads = 0;
    page.frames(100);
    see([{ target: box, isIntersecting: true }]);
    page.frames(120);
    expect(looks).toEqual([0]);
    expect(reads).toBeLessThan(10);
    expect(page.pending()).toBe(0);
    page.motion(false);
    expect(page.pending()).toBe(1);
    see([{ target: box, isIntersecting: false }]);
    expect(page.pending()).toBe(0);
    see([{ target: box, isIntersecting: true }]);
    page.frames(80);
    expect(draws).toEqual([0, 100, 0]);
    stop[0]?.();
    // Notifications already queued when the row left cannot draw it or restart the loop.
    see([{ target: box, isIntersecting: true }]);
    resize([{ target: box }]);
    expect(page.pending()).toBe(0);
    expect(draws).toEqual([0, 100, 0]);
  } finally {
    for (const remove of stop) remove();
    globalThis.matchMedia = matchMedia;
    page.close();
  }
  expect(liveAgentCount()).toBe(0);
});
