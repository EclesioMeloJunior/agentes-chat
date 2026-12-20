import { describe, expect, test } from "bun:test";
import { TAP_DRAG_MS, WHEEL_STEP } from "../src/lib/screen-view";
import { HOLD_MS, Trackpad } from "../src/lib/trackpad";

/** A pad with a clock the test moves, and everything it sent. */
function pad() {
  const sent: string[] = [];
  let timer: { run: () => void; at: number } | null = null;
  let now = 0;
  const t = new Trackpad(
    {
      move: (dx, dy) => sent.push(`move ${dx},${dy}`),
      act: (act) => sent.push(act),
      wheel: (notch) => sent.push(`wheel ${notch}`),
    },
    (run, ms) => {
      timer = { run, at: now + ms };
      return 1 as unknown as ReturnType<typeof setTimeout>;
    },
    () => {
      timer = null;
    },
  );
  const pass = (ms: number) => {
    now += ms;
    const due = timer as { run: () => void; at: number } | null;
    if (due && due.at <= now) {
      timer = null;
      due.run();
    }
  };
  return { t, sent, pass, at: () => now };
}

describe("the trackpad under an agent's screen", () => {
  test("a tap clicks, and a wobble under three points moves nothing", () => {
    const p = pad();
    p.t.down(1, 50, 50, p.at());
    p.t.move(1, 51, 51, p.at());
    p.pass(100);
    p.t.up(1, p.at());
    expect(p.sent).toEqual(["click"]);
  });

  test("a swipe moves the cursor by what the finger travelled and never clicks", () => {
    const p = pad();
    p.t.down(1, 0, 0, p.at());
    p.pass(16);
    p.t.move(1, 10, 0, p.at());
    p.pass(16);
    p.t.move(1, 25, 5, p.at());
    p.t.up(1, p.at());
    expect(p.sent).toEqual(["move 10,0", "move 15,5"]);
  });

  test("a finger that rests presses, moving then drags, and the lift lets go", () => {
    const p = pad();
    p.t.down(1, 0, 0, p.at());
    p.pass(HOLD_MS);
    expect(p.sent).toEqual(["press"]);
    expect(p.t.state.pressed).toBe(true);
    p.t.move(1, 20, 0, p.at());
    p.pass(500);
    p.t.up(1, p.at());
    expect(p.sent).toEqual(["press", "move 20,0", "release"]);
  });

  test("a finger that left its place before the hold's time never presses", () => {
    const p = pad();
    p.t.down(1, 0, 0, p.at());
    p.t.move(1, 30, 0, p.at());
    p.pass(HOLD_MS);
    p.t.up(1, p.at());
    expect(p.sent).toEqual(["move 30,0"]);
  });

  test("a touch right after a tap presses once it moves: tap and drag", () => {
    const p = pad();
    p.t.down(1, 0, 0, p.at());
    p.t.up(1, p.at());
    p.pass(TAP_DRAG_MS - 50);
    p.t.down(1, 0, 0, p.at());
    p.t.move(1, 12, 0, p.at());
    p.t.up(1, p.at());
    expect(p.sent).toEqual(["click", "press", "move 12,0", "release"]);
  });

  test("two quick taps are two clicks", () => {
    const p = pad();
    for (let i = 0; i < 2; i++) {
      p.t.down(1, 0, 0, p.at());
      p.pass(40);
      p.t.up(1, p.at());
      p.pass(40);
    }
    expect(p.sent).toEqual(["click", "click"]);
  });

  test("two fingers going up roll the page down, a notch per step, and their lift is no click", () => {
    const p = pad();
    p.t.down(1, 0, 100, p.at());
    p.t.down(2, 30, 100, p.at());
    p.t.move(1, 0, 100 - WHEEL_STEP * 2, p.at());
    p.t.move(2, 30, 100 - WHEEL_STEP * 2, p.at());
    p.t.up(1, p.at());
    p.t.up(2, p.at());
    expect(p.sent).toEqual(["wheel 1", "wheel 1"]);
  });

  test("a touch the system takes away lets go without a click", () => {
    const p = pad();
    p.t.down(1, 0, 0, p.at());
    p.t.cancel(1, p.at());
    expect(p.sent).toEqual([]);
    p.t.down(1, 0, 0, p.at());
    p.pass(HOLD_MS);
    p.t.cancel(1, p.at());
    expect(p.sent).toEqual(["press", "release"]);
  });
});
