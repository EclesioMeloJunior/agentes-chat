/** Keep the system back gesture free. On Android it can start from either edge. */
export function swipeInsets(android: boolean) {
  return android ? { left: -32, right: -32 } : { left: -24 };
}

// Wait for a deliberate horizontal drag. The default 10 points can catch a drifting vertical scroll.
const SIDEWAYS = 24;
// Gesture Handler takes a numeric bound on each side. Keep an unused direction outside the screen.
const OUT_OF_REACH = 1e6;

/**
 * A closed row leaves a pull toward an empty side to the screen, even when a fast event crosses
 * both thresholds. An open iOS pane needs that direction to close. Android acts on release.
 */
export function swipeOffsets(hasLeft: boolean, hasRight: boolean, openSide: -1 | 0 | 1) {
  return {
    dragOffsetFromLeft: openSide === 0 && !hasLeft ? OUT_OF_REACH : SIDEWAYS,
    dragOffsetFromRight: openSide === 0 && !hasRight ? -OUT_OF_REACH : -SIDEWAYS,
  };
}

/** A small reversal near a threshold shouldn't play another tick. */
export function swipeArmed(distance: number, threshold: number, armed: boolean) {
  "worklet";
  return distance >= threshold - (armed ? 12 : 0);
}

/** An iOS swipe on a single action can commit on release. Reversing past the open pane cancels that side. */
export function fullSwipeSide(side: number, toward: 1 | -1, distance: number, pane: number) {
  "worklet";
  if (distance >= 200) return toward;
  return side === toward && distance < pane ? 0 : side;
}
