import type { OS } from "./type-scale";

/**
 * The bar a pane draws for the screen in it (ADR 0212), in numbers: pure, so the pane (`pane.tsx`), the
 * conversation's title (`panePillRoom` on iOS, `materialPanePill` on Android) and the tests share them.
 */

/** The bar's height under the pane's top inset: the conversation's 44-point pill with 4 points over and under it. */
export const PANE_BAR_HEIGHT = 52;
/** From the pane's edges to what stands at the bar's ends. */
export const PANE_BAR_SIDE = 16;
/** Between the title and what stands beside it. */
export const PANE_BAR_GAP = 8;
/** A button in the bar's capsule on iOS (`IconButton`'s 40 points); Android's are `MATERIAL_PANE_BAR.button`. */
export const PANE_BUTTON = 40;
/** The capsule's padding around its buttons: 44 points tall, as the system's bar buttons are. */
export const PANE_CAPSULE_PAD = 2;

/**
 * Android's pane bar is Material 3's small app bar: 64 tall; its icon buttons, 48 wide side by side (`button`: the
 * finger's target `IconButton` lays them out in there, `TOUCH_OF.android`, kept as a number so this module stays pure,
 * and a test holds the two together), 4 from the pane's edges (`edge`); its title at the start, 16 from the edge with
 * nothing before it (`titleInset` past the edge) and 4 past a button at its start (`titleGap`, the room Material keeps
 * around the title), so 56 after a back button.
 */
export const MATERIAL_PANE_BAR = { height: 64, edge: 4, titleInset: 12, titleGap: 4, button: 48 } as const;

/** The pane bar's height under the pane's top inset on `os`. */
export const paneBarHeight = (os: OS): number => (os === "android" ? MATERIAL_PANE_BAR.height : PANE_BAR_HEIGHT);

/** The capsule holding `buttons` icon buttons after `lead` points of the screen's own views; 0 when it holds nothing. */
export function paneCapsuleWidth(buttons: number, lead: number): number {
  if (buttons <= 0 && lead <= 0) return 0;
  return 2 * PANE_CAPSULE_PAD + Math.max(0, buttons) * PANE_BUTTON + Math.max(0, lead);
}

/**
 * The title's room in a pane's bar, centred on the pane as the conversation's pill is: what is left once the wider
 * side (`side`, what stands at that end) is kept clear of on both sides. Never below zero.
 */
export function paneTitleRoom(width: number, side: number): number {
  return Math.max(0, width - 2 * (PANE_BAR_SIDE + Math.max(0, side) + PANE_BAR_GAP));
}

/**
 * A title kept centred on an Android pane's bar (`MATERIAL_PANE_BAR`) with nothing at its start: `room` is its width,
 * clear of the wider end on both sides (the 16-point keyline at the start; at the end `buttons` 48-point icon buttons
 * after `lead` points of the screen's own views, and the title's gap before them), never under `least`; `shift` is how
 * far past the keyline it starts so it stands in the pane's middle. Short of room it keeps clear of the buttons rather
 * than centred, and never starts before the keyline.
 */
export function materialCentredTitle(
  width: number,
  buttons: number,
  lead: number,
  least = 0,
): { room: number; shift: number } {
  const { edge, titleInset, titleGap, button } = MATERIAL_PANE_BAR;
  const start = edge + titleInset;
  const end = edge + Math.max(0, buttons) * button + Math.max(0, lead) + titleGap;
  const room = Math.max(least, width - 2 * Math.max(start, end));
  const shift = Math.max(0, Math.min((width - room) / 2 - start, width - end - start - room));
  return { room, shift };
}
