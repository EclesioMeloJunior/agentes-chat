import type { AnalyticsEvent, AnalyticsProps } from "./protocol";
import type { Tracker } from "./tracker";

/** Calls kept while the app doesn't know yet whether it sends anything, at most. */
const EARLY_MAX = 50;

/**
 * What an app knows to decide: whether its server collects (`auth-config`'s `analytics`), and who is signed in
 * with whether they allow it (`me`'s `productAnalytics`). Undefined: not known yet.
 */
export interface AnalyticsState {
  collects: boolean | undefined;
  /** The law asks first where the app is (`auth-config`'s `asks`): with nobody signed in, no tracker runs. */
  asks: boolean;
  /** Null: nobody is signed in. `unasked`: they don't allow it because they weren't asked yet, not by their choice. */
  person: { id: string; allows: boolean; unasked: boolean } | null | undefined;
}

/**
 * What the screens call (ADR 0274), one per app. The app's root settles it (`settle`) each time what it knows changes:
 * with its server collecting, a tracker runs for whoever isn't signed in (but where the law asks first) and for a
 * signed-in person who allows it. For one who turned it off it stops, and the device forgets the visitor, so nothing
 * later attaches to them; one who wasn't asked yet keeps the visitor a website left, for their yes. Someone signing in
 * is identified; signing out (or another account) starts a new visitor. Calls made before the first settle wait for it (a screen's effects run before the root's) and go only if a
 * tracker runs; after, with none, they do nothing.
 */
export function createAnalytics() {
  let tracker: Tracker | null = null;
  let decided = false;
  let early: ((t: Tracker) => void)[] = [];
  /** Who was signed in at the last settle: undefined before the first. */
  let seen: string | null | undefined;
  /** Who the running tracker identified. */
  let identified: { tracker: Tracker; id: string } | null = null;

  const call = (fn: (t: Tracker) => void) => {
    if (tracker) fn(tracker);
    else if (!decided && early.length < EARLY_MAX) early.push(fn);
  };

  function use(next: Tracker | null) {
    if (decided && next === tracker) return;
    if (tracker && tracker !== next) tracker.stop();
    tracker = next;
    decided = true;
    const waiting = early;
    early = [];
    if (next) for (const fn of waiting) fn(next);
  }

  return {
    /**
     * Brings the tracker in line with what the app knows; `make` builds one (null where none can run, a page in a
     * frame), `forget` takes the visitor and the session off the device.
     */
    settle(state: AnalyticsState, make: () => Tracker | null, forget: () => void) {
      if (state.collects === undefined || state.person === undefined) return;
      const id = state.person?.id ?? null;
      const { person } = state;
      if (!state.collects || !(person ? person.allows : !state.asks)) {
        use(null);
        if (state.collects && ((person && !person.unasked) || (seen && seen !== id))) forget();
        identified = null;
        seen = id;
        return;
      }
      if (!tracker) use(make());
      if (!tracker) return;
      // Signed out, or another account: what the device knew of the one before isn't the next one's.
      if (seen && seen !== id) tracker.reset();
      seen = id;
      if (id && (identified?.tracker !== tracker || identified.id !== id)) {
        tracker.identify();
        identified = { tracker, id };
      }
    },
    /** The running tracker, or null. */
    tracker: () => tracker,
    view: (path: string, title?: string) => call((t) => t.view(path, title)),
    track: (event: AnalyticsEvent, props?: AnalyticsProps) => call((t) => t.track(event, props)),
  };
}

export type Analytics = ReturnType<typeof createAnalytics>;
