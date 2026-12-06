/**
 * A search at a tab root's foot answers in the root's own scroll view (`SearchSlot`, `SearchSwap`), the one the bar
 * follows: its content takes the list's place while the root's is set aside, still mounted, until the search ends.
 * Where the list goes at each swap, and how far the content leaving is shifted so it stays where it was on the screen
 * as it fades (worklets, as the swap runs on the UI thread); and the list's pull meanwhile, which keeps both mounted.
 * Pure, so the tests read the rules.
 */

/** How far the search's content rises as it comes in, and sinks as it leaves, in points: a few at most. */
export const SEARCH_RISE = 6;

/** A list within this of its top is at its top. */
const AT_TOP = 0.5;

/**
 * The search comes in. `offset` is the list's offset now, `rest` the offset at which the content's top meets the bar's
 * foot. A list scrolled down goes to its top for the search (`to`); one already there stays. The root's content, set
 * aside, is shifted by as much the other way (`shift`), so it fades where it was.
 */
export function searchIn(offset: number, rest: number): { to: number; shift: number } {
  "worklet";
  const to = offset > rest + AT_TOP ? rest : offset;
  return { to, shift: to - offset };
}

/**
 * The search leaves. The list goes back to where the root was when the search came in (`kept`), and the search's
 * content, fading, is shifted by as much the other way, so it stays where it was.
 */
export function searchOut(offset: number, kept: number): { to: number; shift: number } {
  "worklet";
  return { to: kept, shift: kept - offset };
}

/** The root's content fades as the search's comes in (`k`: 0 the root's, 1 the search's), and back: a crossfade. */
export function rootOpacity(k: number): number {
  "worklet";
  return 1 - k;
}

/** The search's content rises by `rise` as it comes in, and sinks by as much as it leaves. */
export function searchLift(k: number, rise: number): number {
  "worklet";
  return (1 - k) * rise;
}

/**
 * The root's pull while the search's content is in its list: the search's (a pull asks for its results again), and
 * only where the root has a pull of its own. Whether the list has a refresh control never changes with the search: on
 * iOS React Native's scroll view holds it as a child before the content, so one that came and went with the search
 * would remount the root's content (its list and where it was scrolled, and the swap itself, which would never run).
 */
export function pullWhileSearching<Pull>(own: Pull | undefined, search: Pull): Pull | undefined {
  return own === undefined ? undefined : search;
}
