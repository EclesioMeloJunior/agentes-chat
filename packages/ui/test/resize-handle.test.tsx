import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { setupDom } from "../testing/dom";

setupDom();

import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { KitWords, ResizeHandle, type ResizeHandleProps } from "../src";

/** The handle the kit gives every pane that sizes: the pointer, the keys, a double click or tap, right to left. */

afterEach(cleanup);

/** Animation frames run only when `flush` says, as a browser runs them once per frame. */
let frames: FrameRequestCallback[] = [];
const flush = () => {
  const now = frames;
  frames = [];
  for (const run of now) run(0);
};
beforeEach(() => {
  frames = [];
  spyOn(globalThis, "requestAnimationFrame").mockImplementation((run: FrameRequestCallback) => {
    frames.push(run);
    return frames.length;
  });
  spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});
});
afterEach(() => mock.restore());

function setup(over: Partial<ResizeHandleProps> = {}, wrap?: (handle: ReactNode) => ReactNode) {
  const calls = { resize: [] as number[], commit: [] as number[], end: 0, reset: 0 };
  const props: ResizeHandleProps = {
    axis: "x",
    value: 300,
    min: 200,
    max: 500,
    onResize: (px) => calls.resize.push(px),
    onCommit: (px) => calls.commit.push(px),
    onEnd: () => calls.end++,
    onReset: () => calls.reset++,
    label: "Width of the list",
    ...over,
  };
  const handle = <ResizeHandle {...props} />;
  const view = render(wrap ? wrap(handle) : handle);
  const el = view.getByRole("separator");
  return { el, calls, view };
}

const mouse = { pointerType: "mouse", pointerId: 1, button: 0 };

/** The page reads right to left: the handle's computed direction says so. */
const rightToLeft = () =>
  spyOn(globalThis, "getComputedStyle").mockImplementation(
    (() => ({ direction: "rtl" }) as CSSStyleDeclaration) as typeof getComputedStyle,
  );

/** A drag by the mouse from (x, y) to each point after it, a frame drawn after each move; then let go. */
function drag(el: HTMLElement, from: [number, number], ...to: [number, number][]) {
  fireEvent.pointerDown(el, { ...mouse, clientX: from[0], clientY: from[1] });
  for (const [x, y] of to) {
    fireEvent.pointerMove(el, { ...mouse, clientX: x, clientY: y });
    flush();
  }
  const last = to.at(-1) ?? from;
  fireEvent.pointerUp(el, { ...mouse, clientX: last[0], clientY: last[1] });
}

describe("dragging it", () => {
  test("on x, the pane before grows to the right; the pane after grows to the left; both stay in their bounds", () => {
    const before = setup();
    drag(before.el, [100, 0], [140, 0]);
    expect(before.calls.resize).toEqual([340]);
    expect(before.calls.commit).toEqual([340]);
    cleanup();
    const after = setup({ grows: "after" });
    drag(after.el, [100, 0], [140, 0]);
    expect(after.calls.commit).toEqual([260]);
    cleanup();
    const clamped = setup();
    drag(clamped.el, [100, 0], [900, 0]);
    expect(clamped.calls.commit).toEqual([500]);
    cleanup();
    const least = setup({ grows: "after" });
    drag(least.el, [100, 0], [900, 0]);
    expect(least.calls.commit).toEqual([200]);
  });

  test("on y, down grows the pane above and up grows the pane below, and the other axis is ignored", () => {
    const above = setup({ axis: "y" });
    drag(above.el, [0, 100], [80, 150]);
    expect(above.calls.commit).toEqual([350]);
    cleanup();
    const below = setup({ axis: "y", grows: "after" });
    drag(below.el, [0, 100], [80, 150]);
    expect(below.calls.commit).toEqual([250]);
  });

  test("right to left, a drag on x is mirrored; on y it isn't", () => {
    rightToLeft();
    const x = setup();
    drag(x.el, [100, 0], [140, 0]);
    expect(x.calls.commit).toEqual([260]);
    cleanup();
    const y = setup({ axis: "y" });
    drag(y.el, [0, 100], [0, 140]);
    expect(y.calls.commit).toEqual([340]);
  });

  test("onResize runs at most once a frame, with the last size; onCommit only once, when let go", () => {
    const { el, calls } = setup();
    fireEvent.pointerDown(el, { ...mouse, clientX: 100 });
    for (const x of [105, 110, 120, 130]) fireEvent.pointerMove(el, { ...mouse, clientX: x });
    expect(calls.resize).toEqual([]);
    expect(frames).toHaveLength(1);
    flush();
    expect(calls.resize).toEqual([330]);
    fireEvent.pointerMove(el, { ...mouse, clientX: 150 });
    flush();
    expect(calls.resize).toEqual([330, 350]);
    expect(calls.commit).toEqual([]);
    // Let go before the last move was drawn: it is drawn, then kept.
    fireEvent.pointerMove(el, { ...mouse, clientX: 160 });
    fireEvent.pointerUp(el, { ...mouse, clientX: 160 });
    expect(calls.resize).toEqual([330, 350, 360]);
    expect(calls.commit).toEqual([360]);
    expect(calls.end).toBe(1);
  });

  test("a press that moved nothing keeps nothing, but still ends", () => {
    const { el, calls } = setup();
    drag(el, [100, 0], [100, 0]);
    expect(calls.resize).toEqual([]);
    expect(calls.commit).toEqual([]);
    expect(calls.end).toBe(1);
  });

  test("taken away by the browser, it goes back where it started, with no commit", () => {
    const { el, calls } = setup();
    fireEvent.pointerDown(el, { ...mouse, clientX: 100 });
    fireEvent.pointerMove(el, { ...mouse, clientX: 180 });
    flush();
    expect(calls.resize).toEqual([380]);
    fireEvent.pointerCancel(el, { ...mouse, clientX: 180 });
    expect(calls.resize).toEqual([380, 300]);
    expect(calls.commit).toEqual([]);
    expect(calls.end).toBe(1);
    expect(el.getAttribute("aria-valuenow")).toBe("300");
  });

  test("data-active is set while it moves, and goes when it ends", () => {
    const { el } = setup();
    fireEvent.pointerDown(el, { ...mouse, clientX: 100 });
    expect(el.hasAttribute("data-active")).toBe(true);
    fireEvent.pointerUp(el, { ...mouse, clientX: 100 });
    expect(el.hasAttribute("data-active")).toBe(false);
  });

  test("a mouse's other buttons start nothing", () => {
    const { el, calls } = setup();
    fireEvent.pointerDown(el, { ...mouse, button: 2, clientX: 100 });
    fireEvent.pointerMove(el, { ...mouse, clientX: 160 });
    flush();
    fireEvent.pointerUp(el, { ...mouse, clientX: 160 });
    expect(calls.resize).toEqual([]);
    expect(calls.end).toBe(0);
  });

  test("measure is read when a drag starts, in place of the value", () => {
    let measured = 0;
    const { el, calls } = setup({
      measure: () => {
        measured++;
        return 420;
      },
    });
    expect(measured).toBe(0);
    drag(el, [100, 0], [110, 0]);
    expect(measured).toBe(1);
    expect(calls.commit).toEqual([430]);
  });

  test("the press and its click are the handle's alone: nothing under it hears them", () => {
    const parent = { down: 0, click: 0, dbl: 0 };
    const { el } = setup({}, (handle) => (
      // biome-ignore lint/a11y/noStaticElementInteractions: a parent that listens, as a sortable header does
      // biome-ignore lint/a11y/useKeyWithClickEvents: the click is the subject here
      <div onPointerDown={() => parent.down++} onClick={() => parent.click++} onDoubleClick={() => parent.dbl++}>
        {handle}
      </div>
    ));
    const down = fireEvent.pointerDown(el, { ...mouse, clientX: 100 });
    fireEvent.pointerUp(el, { ...mouse, clientX: 100 });
    fireEvent.click(el);
    fireEvent.doubleClick(el);
    expect(down).toBe(false);
    expect(parent).toEqual({ down: 0, click: 0, dbl: 0 });
  });
});

describe("putting it back", () => {
  test("a mouse's double click resets", () => {
    const { el, calls } = setup();
    fireEvent.pointerDown(el, { ...mouse, clientX: 100 });
    fireEvent.pointerUp(el, { ...mouse, clientX: 100 });
    fireEvent.doubleClick(el);
    expect(calls.reset).toBe(1);
  });

  test("a finger's double tap resets once, even where the browser also tells a double click; a slow one doesn't", () => {
    const now = spyOn(performance, "now");
    const { el, calls } = setup();
    const tap = (at: number, x = 100) => {
      now.mockReturnValue(at);
      const finger = { pointerType: "touch", pointerId: at, clientX: x, clientY: 10 };
      fireEvent.pointerDown(el, finger);
      fireEvent.pointerUp(el, finger);
    };
    tap(1000);
    tap(1200);
    fireEvent.doubleClick(el);
    expect(calls.reset).toBe(1);
    tap(5000);
    tap(5600);
    expect(calls.reset).toBe(1);
    // Far apart: two taps, not one double tap.
    tap(9000, 100);
    tap(9100, 140);
    expect(calls.reset).toBe(1);
  });
});

describe("the keys", () => {
  const key = (el: HTMLElement, k: string, held: { shiftKey?: boolean; altKey?: boolean } = {}) =>
    fireEvent.keyDown(el, { key: k, ...held });

  test("arrows step 16, Shift four steps; Home and End go to the bounds; each key keeps and ends", () => {
    const { el, calls } = setup();
    key(el, "ArrowRight");
    key(el, "ArrowLeft", { shiftKey: true });
    key(el, "Home");
    key(el, "End");
    expect(calls.resize).toEqual([316, 236, 200, 500]);
    expect(calls.commit).toEqual([316, 236, 200, 500]);
    expect(calls.end).toBe(4);
    expect(el.getAttribute("aria-valuenow")).toBe("500");
  });

  test("on y the up and down arrows; a pane after shrinks with the arrow that grows the one before", () => {
    const y = setup({ axis: "y", step: 10 });
    key(y.el, "ArrowDown");
    key(y.el, "ArrowRight");
    expect(y.calls.resize).toEqual([310]);
    cleanup();
    const after = setup({ grows: "after" });
    key(after.el, "ArrowRight");
    expect(after.calls.resize).toEqual([284]);
  });

  test("Enter keeps the size on the screen; a key with Alt, or any other key, is not the handle's", () => {
    const { el, calls } = setup({ measure: () => 333 });
    key(el, "Enter");
    expect(calls.commit).toEqual([333]);
    key(el, "ArrowRight", { altKey: true });
    key(el, "a");
    expect(calls.commit).toEqual([333]);
    expect(calls.end).toBe(1);
  });

  test("right to left, the arrows on x follow the screen", () => {
    rightToLeft();
    const { el, calls } = setup();
    key(el, "ArrowLeft");
    expect(calls.resize).toEqual([316]);
  });
});

describe("what it says", () => {
  test("a separator with its orientation, values and name; the kit's words give its hint", () => {
    const { el } = setup({ value: 299.6, min: 199.6, max: 500.4 });
    expect(el.getAttribute("aria-orientation")).toBe("vertical");
    expect(el.getAttribute("aria-valuenow")).toBe("300");
    expect(el.getAttribute("aria-valuemin")).toBe("200");
    expect(el.getAttribute("aria-valuemax")).toBe("500");
    expect(el.getAttribute("aria-label")).toBe("Width of the list");
    expect(el.tabIndex).toBe(0);
    expect(el.title).toBe("Drag to resize · double-click to reset");
    expect(el.className).toBe("ac-resize ac-resize--x ac-resize--gutter");
    cleanup();
    const words = {
      close: "Close",
      more: "More options",
      discardChanges: "Discard changes?",
      discard: "Discard",
      keepEditing: "Keep editing",
      resizeHint: "The app's own hint",
    };
    const y = setup({ axis: "y", variant: "edge", className: "own" }, (handle) => (
      <KitWords value={words}>{handle}</KitWords>
    ));
    expect(y.el.getAttribute("aria-orientation")).toBe("horizontal");
    expect(y.el.title).toBe("The app's own hint");
    expect(y.el.className).toBe("ac-resize ac-resize--y ac-resize--edge own");
  });
});
