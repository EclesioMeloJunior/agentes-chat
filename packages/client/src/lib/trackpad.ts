import { DRAG_REST, type Drag, type DragAct, dragStep, WHEEL_STEP } from "./screen-view";

/*
 * A trackpad under an agent's screen, as the phone app's (ADR 0098): one finger moves the cursor, a tap clicks, a hold
 * or a touch right after a tap presses and drags, two fingers scroll. Fed with plain touches and a clock, so it runs
 * the same wherever fingers come from, and in tests. The phone app's own gestures take these same numbers.
 */

/** How long a finger rests before it presses. */
export const HOLD_MS = 320;
/** Points a finger travels before it moves the cursor: a tap's own wobble moves nothing. */
export const SWIPE_START = 3;
/** A tap: lifted this soon, having gone no further than this. A hold allows the same distance. */
export const TAP_MS = 260;
export const TAP_DISTANCE = 8;

export interface PadHandlers {
  /** The finger moved by this much, at this speed in points per millisecond. */
  move(dx: number, dy: number, speed: number): void;
  act(act: Exclude<DragAct, null>): void;
  /** One notch of the wheel: 1 down the page, -1 up it. */
  wheel(notch: 1 | -1): void;
}

interface Finger {
  x: number;
  y: number;
  at: number;
}

type Timer = ReturnType<typeof setTimeout>;

export class Trackpad {
  private fingers = new Map<number, Finger>();
  private drag: Drag = DRAG_REST;
  /** Where and when this touch began, and how far it went at most. */
  private start: Finger | null = null;
  private far = 0;
  /** A second finger came during this touch: it scrolls, and its lift is no tap. */
  private two = false;
  private wheelLeft = 0;
  private holding: Timer | null = null;

  constructor(
    private readonly on: PadHandlers,
    private readonly schedule: (run: () => void, ms: number) => Timer = setTimeout,
    private readonly unschedule: (id: Timer) => void = clearTimeout,
  ) {}

  /** How many fingers are on the pad, and whether the button is held: what the pad draws. */
  get state() {
    return { fingers: this.fingers.size, pressed: this.drag.touch === "down" };
  }

  down(id: number, x: number, y: number, at: number) {
    if (this.fingers.size >= 2) return;
    this.fingers.set(id, { x, y, at });
    if (this.fingers.size === 2) {
      this.two = true;
      this.wheelLeft = 0;
      this.rest();
      return;
    }
    this.start = { x, y, at };
    this.far = 0;
    this.two = false;
    this.step("touch", at);
    this.holding = this.schedule(() => {
      this.holding = null;
      if (this.fingers.size === 1 && this.far <= TAP_DISTANCE) this.step("hold", at + HOLD_MS);
    }, HOLD_MS);
  }

  move(id: number, x: number, y: number, at: number) {
    const finger = this.fingers.get(id);
    if (!finger) return;
    const dx = x - finger.x;
    const dy = y - finger.y;
    const elapsed = Math.max(1, at - finger.at);
    this.fingers.set(id, { x, y, at });
    if (this.two) {
      // Both fingers go the same way: each brings half of what the pair travelled.
      this.wheelLeft += dy / 2;
      while (Math.abs(this.wheelLeft) >= WHEEL_STEP) {
        // Fingers going up roll the page down, as on a phone.
        const notch = this.wheelLeft < 0 ? 1 : -1;
        this.wheelLeft += notch * WHEEL_STEP;
        this.on.wheel(notch);
      }
      return;
    }
    if (!this.start) return;
    const was = this.far;
    this.far = Math.max(this.far, Math.hypot(x - this.start.x, y - this.start.y));
    if (this.far > TAP_DISTANCE) this.rest();
    if (this.far < SWIPE_START) return;
    if (was < SWIPE_START) this.step("move", at);
    this.on.move(dx, dy, Math.hypot(dx, dy) / elapsed);
  }

  up(id: number, at: number) {
    this.lift(id, at, true);
  }

  /** The system took the touch: a lift that never clicks. */
  cancel(id: number, at: number) {
    this.lift(id, at, false);
  }

  private lift(id: number, at: number, mayTap: boolean) {
    if (!this.fingers.delete(id)) return;
    if (this.fingers.size > 0) return;
    this.rest();
    const tapped = mayTap && !this.two && this.start && this.far <= TAP_DISTANCE && at - this.start.at <= TAP_MS;
    if (tapped) this.step("tap", at);
    this.step("lift", at);
    this.start = null;
  }

  private rest() {
    if (this.holding !== null) this.unschedule(this.holding);
    this.holding = null;
  }

  private step(event: Parameters<typeof dragStep>[1], at: number) {
    const next = dragStep(this.drag, event, at);
    this.drag = next.drag;
    if (next.act) this.on.act(next.act);
  }
}
