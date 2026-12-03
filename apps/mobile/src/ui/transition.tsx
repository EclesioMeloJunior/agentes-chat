import { NavigationContext, NavigationRouteContext } from "expo-router/react-navigation";
import { type ReactNode, useContext, useEffect, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";
import { isStill } from "@/features/links/landing";
import { FADE_IN } from "./entrances";
import { usePane } from "./pane";
import { TOUCH } from "./rhythm";
import { useTheme } from "./theme";

/**
 * The longest a screen waits for its slide to end before what waits for it comes anyway: past any push or sheet the
 * system plays (about 0.35 s to 0.5 s), short enough that a lost end is never felt as a wait.
 */
export const TRANSITION_MAX_MS = 700;

/** The stack events read here (the native stack's `transitionEnd`, which the plain context type omits). */
type StackEvents = {
  addListener(event: "transitionEnd", listener: () => void): () => void;
  getState?: () => { routes?: readonly { key: string }[] } | undefined;
};

/** How many screens' arrivals are kept (`arrived`, `firstSeen`): far more than a stack ever holds. */
const KEPT = 200;
/** Screens whose slide in has ended, by route key: a part drawn later on the same screen waits for nothing. */
const arrived = new Set<string>();
/** When a screen first asked (`useTransitionDone`), by route key: past `TRANSITION_MAX_MS`, its slide is long over. */
const firstSeen = new Map<string, number>();

function keep<T>(kept: { size: number; keys(): Iterator<T>; delete(key: T): boolean }) {
  if (kept.size <= KEPT) return;
  const oldest = kept.keys().next();
  if (!oldest.done) kept.delete(oldest.value);
}

/**
 * A stack tells that a screen's slide in has ended (its `transitionEnd`, not closing): what that screen draws from
 * then on comes at once, even a part that mounts after the slide (a list that waited for its data).
 */
export function noteTransitionEnd(routeKey: string) {
  arrived.add(routeKey);
  keep(arrived);
}

/** Whether the screen `routeKey` has arrived, as far as anything here knows: told so, or first seen long enough ago. */
function hasArrived(routeKey: string): boolean {
  if (arrived.has(routeKey)) return true;
  const seen = firstSeen.get(routeKey);
  if (seen === undefined) {
    firstSeen.set(routeKey, Date.now());
    keep(firstSeen);
    return false;
  }
  return Date.now() - seen >= TRANSITION_MAX_MS;
}

/**
 * Whether nothing slides this screen in: a stack's first screen (a tab's root, drawn under the system's own tab
 * switch), a screen opened in place (`stillHref`), or one in a split's pane (ADR 0212).
 */
function arrivesStill(navigation: StackEvents | undefined, routeKey: string | undefined, params: unknown): boolean {
  if (!navigation || !routeKey) return true;
  if (isStill(params)) return true;
  const first = navigation.getState?.()?.routes?.[0]?.key;
  return first === routeKey;
}

/**
 * False until the screen's push (or sheet) has ended, its stack's `transitionEnd`, then true for good: what is heavy to
 * draw, or moves, comes then, so the system's slide has the threads to itself. A screen that nothing slides in (a
 * stack's root, one opened in place, one in a pane) is done at once, as is a part that mounts once its screen is in;
 * a lost end lets go after `TRANSITION_MAX_MS`.
 */
export function useTransitionDone(): boolean {
  const navigation = useContext(NavigationContext) as unknown as StackEvents | undefined;
  const route = useContext(NavigationRouteContext);
  const inPane = usePane() !== null;
  const key = route?.key;
  const [done, setDone] = useState(
    () => inPane || arrivesStill(navigation, key, route?.params) || (key !== undefined && hasArrived(key)),
  );
  useEffect(() => {
    if (done) return;
    const end = () => {
      if (key) noteTransitionEnd(key);
      setDone(true);
    };
    const timer = setTimeout(end, TRANSITION_MAX_MS);
    const off = navigation?.addListener("transitionEnd", end);
    return () => {
      clearTimeout(timer);
      off?.();
    };
  }, [done, navigation, key]);
  return done;
}

/**
 * Draws `children` once the screen's slide has ended (`useTransitionDone`): a section below the first screenful, or one
 * costly to draw (many faces, a chart), stays out of the slide's frames. `fade`: it may be in view, so it fades in with
 * the app's entrance (at once with reduced motion) rather than popping in. `room`: the height it is known to take, kept
 * meanwhile so nothing under it moves when it comes. Only this wrapper draws again when the slide ends.
 */
export function AfterTransition({
  children,
  fade = false,
  room,
}: {
  children: ReactNode;
  fade?: boolean;
  room?: number;
}) {
  const done = useTransitionDone();
  // Only what waited fades in: drawn at once (nothing slid the screen in), it is simply there.
  const [waited] = useState(!done);
  const { reducedMotion } = useTheme();
  if (!done) return room ? <View style={{ minHeight: room }} /> : null;
  if (!fade || !waited || reducedMotion) return children;
  return <Animated.View entering={FADE_IN}>{children}</Animated.View>;
}

/** Rows beyond a screenful (a finger's 44 each, the shortest a row is, and a few more) are never seen while it slides. */
export function useScreenRows(): number {
  const { height } = useWindowDimensions();
  return Math.ceil(height / TOUCH) + 4;
}

/**
 * How many of a long list's rows to draw now: a screenful while the screen slides in (`first`, default
 * `useScreenRows`), all of them once it has (as a list renders its first rows first). What can't be seen yet costs the
 * push nothing, and nothing in view changes when the rest comes. For rows grouped under headings, slice them before
 * grouping: `byDay(rows.slice(0, useRevealCount()))`.
 */
export function useRevealCount(first?: number): number {
  const done = useTransitionDone();
  const screenful = useScreenRows();
  return done ? Number.POSITIVE_INFINITY : (first ?? screenful);
}
