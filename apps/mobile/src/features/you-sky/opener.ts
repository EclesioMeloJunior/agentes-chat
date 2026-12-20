/**
 * The bar's mark opening You the way the swipe does (ADR 0035, addendum of 2026-12-05): Chats holds its open here
 * while it is in front (`SwipeToYou`), and the mark's tap plays it, the sky coming in from the edge with no mark to
 * form. Anywhere else (another tab root, a pane, reduced motion, the switch off) nobody holds it and the mark pushes
 * You as before.
 */
type Open = () => boolean;

let held: Open | null = null;

/** Chats holds the open while it is in front; the returned function lets go of it (only of its own). */
export function holdYouSkyOpen(open: Open): () => void {
  held = open;
  return () => {
    if (held === open) held = null;
  };
}

/** Plays the open if Chats holds one; false when nobody does (push You plainly then). */
export function playYouSky(): boolean {
  return held?.() ?? false;
}

// Android can still be drawing the outgoing tab after it has lost focus. Keep its sky in place until
// the destination finishes covering it. The origin can leave, go to the background or cancel first.
let onArrival: (() => void) | undefined;

export function waitForYou(rest: () => void): () => void {
  onArrival = rest;
  return () => {
    if (onArrival === rest) onArrival = undefined;
  };
}

export function youArrived() {
  const rest = onArrival;
  onArrival = undefined;
  rest?.();
}
