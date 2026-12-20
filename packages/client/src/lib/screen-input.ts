/*
 * What a person's fingers send to an agent's screen (ADR 0098): the keys a phone keyboard lacks, what its hidden field
 * typed, and the pointer's pace. Pure: the phone app and the web's page for an outside chat share it.
 */

/** The keys a phone keyboard lacks, on the row over it while typing on the screen (`SCREEN_KEYS` on the page). */
export const SCREEN_ROW_KEYS = ["Escape", "Tab", "ArrowLeft", "ArrowUp", "ArrowDown", "ArrowRight"] as const;
export type ScreenRowKey = (typeof SCREEN_ROW_KEYS)[number];
/** Every key the app presses on the screen: the row's, and the keyboard's own Return and Backspace. */
export type ScreenKey = ScreenRowKey | "Enter" | "Backspace";

/**
 * What the phone keyboard did to the field nobody sees, from its text before to its text now, as keys on the screen:
 * Backspaces for what went, then what came. Counted in characters, so an emoji is one Backspace. A change in the middle
 * (the keyboard's caret moved) takes back to it and types the rest again, which leaves the screen's text the same.
 */
export function typedSince(before: string, after: string): { back: number; typed: string } {
  const was = [...before];
  const now = [...after];
  let same = 0;
  while (same < was.length && same < now.length && was[same] === now[same]) same++;
  return { back: was.length - same, typed: now.slice(same).join("") };
}

/** RFB's buttons: the left one, and the wheel's two directions (pressed and let go per notch). */
export const BUTTON = { none: 0, left: 1, wheelUp: 8, wheelDown: 16 } as const;

/**
 * How often a moving pointer reaches the page: a touch moves far more often than a stream needs to hear. The same pace
 * noVNC keeps for a mouse (`MOUSE_MOVE_DELAY`), so the agent's screen answers a finger as it answers a mouse on the web.
 */
export const POINTER_MS = 16;

type Send = (x: number, y: number, buttons: number) => void;

/**
 * The pointer on its way to the page. The first move goes at once, so a touch never starts late; while it keeps moving,
 * only the newest goes at each tick. A change of buttons goes at once, and after the move before it, so a click lands
 * where the cursor was seen.
 */
export class PointerLine {
  private buttons: number = BUTTON.none;
  private waiting: { x: number; y: number } | null = null;
  private tick: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly send: Send,
    private readonly schedule: (run: () => void, ms: number) => ReturnType<typeof setTimeout> = setTimeout,
    private readonly unschedule: (id: ReturnType<typeof setTimeout>) => void = clearTimeout,
  ) {}

  move(x: number, y: number) {
    this.waiting = { x, y };
    if (this.tick !== null) return;
    this.flush();
    this.wait();
  }

  /** Presses or lets go of these buttons where the pointer is. */
  press(x: number, y: number, buttons: number) {
    this.flush();
    this.buttons = buttons;
    this.send(x, y, buttons);
  }

  /** One click, down and up. */
  click(x: number, y: number, button: number = BUTTON.left) {
    this.flush();
    this.send(x, y, this.buttons | button);
    this.send(x, y, this.buttons);
  }

  /** Stops waiting: the view is going. */
  stop() {
    if (this.tick !== null) this.unschedule(this.tick);
    this.tick = null;
    this.waiting = null;
  }

  private wait() {
    this.tick = this.schedule(() => {
      this.tick = null;
      if (!this.waiting) return;
      this.flush();
      this.wait();
    }, POINTER_MS);
  }

  private flush() {
    if (!this.waiting) return;
    const { x, y } = this.waiting;
    this.waiting = null;
    this.send(x, y, this.buttons);
  }
}
