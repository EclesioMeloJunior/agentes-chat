import { flushSync } from "react-dom";

/**
 * The computer's full screen comes and goes as one movement (ADR 0058 §19): a view transition of the page, whose parts
 * are named only while it runs (`html[data-cmp-morph]`, computer.css). `open`: the window grows into the app, its screen
 * with it, the agent's face goes down from the window's head into the dock, and the dock rises last. `grow`:
 * a card in the conversation does the same, its page becoming the screen. `close` and `shrink` run them back. Where the
 * engine has no view transitions, or the person asked for less motion, the change is at once, and the dock comes in by
 * itself unless motion is off (`html[data-cmp-enter]`).
 */
export type MorphKind = "open" | "close" | "grow" | "shrink";

type Transition = { finished: Promise<void> };
type WithTransitions = Document & { startViewTransition?: (update: () => void) => Transition };

/** How long the dock's own entrance takes where there is no view transition (computer.css, `cmp-dock-in`). */
const ENTER_MS = 400;

let running = 0;

const stillMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface MorphMarks {
  /** While the page still shows what was: names what the movement starts from. */
  before?: () => void;
  /** Inside the change, once React drew it: names what the movement ends on (and unnames what it started from). */
  after?: () => void;
  /** Once it ended, or at once with no movement: takes back what `before` and `after` named. */
  done?: () => void;
}

/** Runs `update` (a React state change) as the full screen's movement of `kind` (see above). */
export function morph(kind: MorphKind, update: () => void, marks: MorphMarks = {}) {
  const root = document.documentElement;
  const doc = document as WithTransitions;
  const token = ++running;
  if (stillMotion() || typeof doc.startViewTransition !== "function") {
    update();
    marks.done?.();
    if (stillMotion() || kind === "close" || kind === "shrink") return;
    root.dataset.cmpEnter = kind;
    setTimeout(() => {
      if (running === token) delete root.dataset.cmpEnter;
    }, ENTER_MS);
    return;
  }
  root.dataset.cmpMorph = kind;
  marks.before?.();
  const done = () => {
    marks.done?.();
    if (running === token) delete root.dataset.cmpMorph;
  };
  try {
    doc
      .startViewTransition(() => {
        flushSync(update);
        marks.after?.();
      })
      .finished.then(done, done);
  } catch {
    // An engine that refuses this transition (another one is starting): the change alone.
    update();
    done();
  }
}

/**
 * What the card a full screen grows out of (or shrinks back into) is in the movement, named only while it runs
 * (computer.css `[data-cmp-from]`): `frame`, what grows, its page the screen; `behind`, the card itself left in the
 * conversation under the dialog it became, unseen until the movement ends; null once it ended.
 */
export function markFrom(card: HTMLElement | null | undefined, as: "frame" | "behind" | null) {
  if (!card) return;
  if (as) card.dataset.cmpFrom = as;
  else delete card.dataset.cmpFrom;
}
