import {
  ANALYTICS_EVENTS,
  type AnalyticsEvent,
  type AnalyticsProps,
  type EventBody,
  type IdentifyAnswer,
  newTrackerId,
  TRACKER_ID,
  TRACKER_LIMITS,
  type TrackerBodies,
  type TrackerCall,
  type TrackerSend,
  type ViewBody,
} from "./protocol";

/**
 * Where a tracker lives (`./web`, `./native`): how it sends, where it keeps the visitor and the session, and what a
 * view and an event say about where they were seen.
 */
export interface TrackerHome {
  send: TrackerSend;
  /** The visitor's id, made and kept on first use. */
  visitor(): string;
  setVisitor(id: string): void;
  /** The session's id: a new one after `timeoutMs` with nothing; asking counts as something. */
  session(timeoutMs: number): string;
  /** Ends the session, keeping the visitor: the next call starts one. */
  clearSession(): void;
  /** Forgets the visitor and the session (someone signed out): the new visitor's id. */
  resetVisitor(): string;
  /** A view's fields about where it was seen: the web's host, referrer and campaign, the phone's device. */
  viewFields(): Omit<ViewBody, "visitorId" | "sessionId" | "pageViewId" | "path" | "title">;
  /** An event's: the web's host and campaign, the phone's platform. */
  eventFields(): Pick<EventBody, "hostname" | "queryString" | "platform">;
  /** The clock and the timers; a test's own. */
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

export interface Tracker {
  /** A view of `path`, a route's template or a flow's step, titled `title` (fixed; the path when not given). */
  view(path: string, title?: string): void;
  /** An event of the list, on the view on screen. */
  track(event: AnalyticsEvent, props?: AnalyticsProps): void;
  /** Someone is signed in: the server says who, and the collector puts this visitor with them. */
  identify(): void;
  /** One more click or tap on the view on screen. */
  tap(): void;
  /** The app went out of sight (a hidden tab, the phone's app in the background): the view's duration goes. */
  hidden(): void;
  /** The app is back: a heartbeat after a while, the view again after the session ended. */
  shown(): void;
  /** Someone signed out: a new visitor, with nothing of the one before. */
  reset(): void;
  /** Sends the view in its delay and the duration of the one on screen (the page is closing). */
  flush(): void;
  /** Stops for good (analytics turned off): what waits is dropped. */
  stop(): void;
  visitorId(): string;
}

/** A session ends after this long with nothing. */
export const SESSION_TIMEOUT_MS = 30 * 60_000;
/** The first view waits this long (a redirect replaces it), the others this long (a screen passed through isn't one). */
const FIRST_VIEW_DELAY_MS = 300;
const VIEW_DELAY_MS = 1000;
/** Back after more than this, the session still on: a heartbeat. */
const HEARTBEAT_AFTER_MS = 5 * 60_000;
/** An identify that never answers stops holding the next one after this long. */
const IDENTIFY_TIMEOUT_MS = 10_000;
/** Events kept until the first view goes (a session starts with a view), at most. */
const EARLY_EVENTS_MAX = 100;

/**
 * The tracker (ADR 0274), the same on the web and the phone: views wait a moment before going, so a redirect or a
 * screen passed through isn't counted; events wait for the first view, so a session never starts without one; a view's
 * duration goes when the next one starts or the app hides; back after a while, a heartbeat keeps the session, and after
 * the session ended the view goes again. Nothing it does throws, and a call that fails is the home's to keep or drop.
 */
export function createTracker(home: TrackerHome, options: { sessionTimeoutMs?: number } = {}): Tracker {
  const timeout = options.sessionTimeoutMs ?? SESSION_TIMEOUT_MS;
  const now = home.now ?? Date.now;
  const setTimer = home.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = home.clearTimer ?? ((timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const send = <C extends TrackerCall>(call: C, body: TrackerBodies[C]) => {
    try {
      void home.send(call, body).catch(() => undefined);
    } catch {
      // A send that throws at once is one that failed.
    }
  };

  let stopped = false;
  let visitorId: string | null = null;
  const visitor = () => {
    visitorId ??= home.visitor();
    return visitorId;
  };

  type Pending = { body: ViewBody; at: number; timer: unknown };
  /** The view in its delay: it goes when the delay ends, or sooner when an event needs it; another view drops it. */
  let pending: Pending | null = null;
  /** The view on screen, once sent: its duration goes when it ends. */
  let current: { id: string; path: string; title: string; at: number } | null = null;
  /** The view last asked for, sent or waiting: a repeat isn't a new one, and a session that ended starts with it. */
  let last: { path: string; title: string } | null = null;
  let firstView = true;
  let firstViewSent = false;
  let early: (() => void)[] = [];
  let clicks = 0;
  let hiddenAt = 0;
  let identifying = false;
  let identifyAgain = false;

  function drainEarly() {
    if (firstViewSent) return;
    firstViewSent = true;
    const waiting = early;
    early = [];
    for (const fn of waiting) fn();
  }

  function sendView(view: Pending) {
    if (pending === view) pending = null;
    current = { id: view.body.pageViewId, path: view.body.path, title: view.body.title, at: view.at };
    send("e", view.body);
    drainEarly();
  }

  function flushPending() {
    if (!pending) return;
    clearTimer(pending.timer);
    sendView(pending);
  }

  function dropPending() {
    if (!pending) return;
    clearTimer(pending.timer);
    pending = null;
  }

  /** The view on screen ended: its duration goes (under a second, it waits to be longer). */
  function endView() {
    if (!current) return;
    const seconds = Math.round((now() - current.at) / 1000);
    if (seconds < 1) return;
    send("b", {
      pageViewId: current.id,
      duration: Math.min(seconds, TRACKER_LIMITS.durationMax),
      ...(clicks > 0 ? { clickCount: clicks } : {}),
    });
    current = null;
  }

  const tracker: Tracker = {
    view(path, title = path) {
      if (stopped || path === last?.path) return;
      last = { path, title };
      dropPending();
      endView();
      clicks = 0;
      const body: ViewBody = {
        visitorId: visitor(),
        sessionId: home.session(timeout),
        pageViewId: newTrackerId(),
        path,
        title,
        ...home.viewFields(),
      };
      const view: Pending = { body, at: now(), timer: null };
      view.timer = setTimer(
        () => {
          if (pending === view) sendView(view);
        },
        firstView ? FIRST_VIEW_DELAY_MS : VIEW_DELAY_MS,
      );
      firstView = false;
      pending = view;
    },

    track(event, props) {
      if (stopped || !(ANALYTICS_EVENTS as readonly string[]).includes(event)) return;
      // The view in its delay goes first, so the collector has the session before the event.
      flushPending();
      if (!firstViewSent) {
        if (early.length < EARLY_EVENTS_MAX) early.push(() => tracker.track(event, props));
        return;
      }
      const on = current ?? last;
      send("ce", {
        visitorId: visitor(),
        sessionId: home.session(timeout),
        eventName: event,
        ...(props ? { properties: props } : {}),
        path: on?.path ?? "/",
        title: on?.title ?? "",
        ...home.eventFields(),
      });
    },

    identify() {
      if (stopped) return;
      // One at a time: the next one goes with the visitor the first one's answer may have changed.
      if (identifying) {
        identifyAgain = true;
        return;
      }
      identifying = true;
      const was = visitor();
      const guard = setTimer(() => {
        identifying = false;
      }, IDENTIFY_TIMEOUT_MS);
      let answered: Promise<unknown>;
      try {
        answered = home.send("i", { visitorId: was });
      } catch (error) {
        answered = Promise.reject(error);
      }
      answered
        .then((answer) => {
          // Someone signed out meanwhile (`reset`): the answer is about the visitor before, not the new one.
          if (stopped || visitorId !== was || !answer || typeof answer !== "object") return;
          const { visitorId: kept, resetSession } = answer as IdentifyAnswer;
          if (typeof kept === "string" && kept !== was && TRACKER_ID.test(kept)) {
            home.setVisitor(kept);
            visitorId = kept;
            // A view still waiting goes as the visitor the collector keeps, unless the visit was someone else's: it
            // stays theirs, with their session.
            if (pending && !resetSession) pending.body.visitorId = kept;
          }
          if (resetSession === true) home.clearSession();
        })
        .catch(() => undefined)
        .finally(() => {
          clearTimer(guard);
          identifying = false;
          if (identifyAgain) {
            identifyAgain = false;
            tracker.identify();
          }
        });
    },

    tap() {
      if (!stopped) clicks++;
    },

    hidden() {
      if (stopped) return;
      endView();
      hiddenAt = now();
    },

    shown() {
      if (stopped || hiddenAt === 0) return;
      const away = now() - hiddenAt;
      hiddenAt = 0;
      if (away >= timeout) {
        // The session ended: the view goes again, and starts the next one.
        const again = last;
        last = null;
        if (again) tracker.view(again.path, again.title);
      } else if (away > HEARTBEAT_AFTER_MS) {
        send("h", { visitorId: visitor(), sessionId: home.session(timeout) });
      } else {
        home.session(timeout);
      }
    },

    reset() {
      if (stopped) return;
      endView();
      dropPending();
      identifying = false;
      identifyAgain = false;
      visitorId = home.resetVisitor();
      current = null;
      last = null;
      firstView = true;
      firstViewSent = false;
      early = [];
      clicks = 0;
      hiddenAt = 0;
    },

    flush() {
      if (stopped) return;
      flushPending();
      endView();
    },

    stop() {
      stopped = true;
      dropPending();
      early = [];
      current = null;
    },

    visitorId: visitor,
  };
  return tracker;
}
