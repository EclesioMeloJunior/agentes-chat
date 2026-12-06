/**
 * Where the iPhone's bottom toolbar (`features/dock/SectionBar`: the places button and the system's search field, in
 * Liquid Glass) stands at a tab root's foot, for what is laid out against it: the fade over the list under it
 * (`ToolbarFade`), the work line's capsule over it and the team that peeks past Chats' end. Measured in the
 * Simulator's pictures, on iOS 26.5 and 27.2: on the iPhone 17, 17e and the largest iPhone, which have a home
 * indicator (34 points of bottom safe area), and on the iPhone SE, which has none (no bottom inset). The toolbar
 * stands at the same height over the screen's bottom edge on all of them, so what stands against it is laid out from
 * that edge by these numbers, never from the bottom safe area. Pure (no React Native import), so it is unit-tested.
 */

/** The glass items' height, and the places button's width (it is round). */
export const TOOLBAR_ITEMS = 48;
/**
 * The glass's foot and its top edge, in points over the screen's bottom edge: 28 and 76, with a home indicator or
 * without one (with one, the items reach 6 into its room).
 */
export const TOOLBAR_FOOT = 28;
export const TOOLBAR_TOP = TOOLBAR_FOOT + TOOLBAR_ITEMS;

/**
 * Across the screen, on every width measured (375 to 440 points): the items stand 28 in from each side, the places
 * button at the leading one, then 12 of room, then the search field, which takes the rest.
 */
export const TOOLBAR_MARGIN = 28;
export const TOOLBAR_SPACING = 12;

/**
 * Where the search field stands across a screen `width` points wide, its edges in points from the screen's left, and
 * its straight top (`flat`): its ends are round, each as wide as half its height, so its top drops away there.
 */
export function toolbarField(width: number): { left: number; right: number; flat: { left: number; right: number } } {
  const left = TOOLBAR_MARGIN + TOOLBAR_ITEMS + TOOLBAR_SPACING;
  const right = width - TOOLBAR_MARGIN;
  const end = TOOLBAR_ITEMS / 2;
  return { left, right, flat: { left: left + end, right: right - end } };
}
