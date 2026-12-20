import { type DeviceFields, newTrackerId, type TrackerCall, type TrackerSend } from "./protocol";
import { createTracker, type Tracker, type TrackerHome } from "./tracker";

/** The phone's key-value file, read and written at once (the app's preferences file). */
export interface NativeStorage {
  read(key: NativeKey): string | null;
  /** Null removes it. */
  write(key: NativeKey, value: string | null): void;
}

/** What the tracker keeps on the phone. */
export type NativeKey = "visitor" | "session" | "session-at" | "queue";

/** The phone and the app, as a view says them. */
export interface NativeDevice {
  platform: NonNullable<DeviceFields["platform"]>;
  osVersion: string;
  appVersion?: string;
  /** The model ("iPhone 16"), never the name its owner gave it. */
  deviceModel?: string;
  /** The screen's size in points. */
  screen(): { width: number; height: number };
}

export interface NativeTrackerOptions {
  /** Posts a call to the app's server (`api.analytics.send`); rejects when it didn't get there. */
  send: TrackerSend;
  storage: NativeStorage;
  device: NativeDevice;
  sessionTimeoutMs?: number;
  /** Calls kept while they can't get through, at most (the oldest go first). */
  queueMax?: number;
  /** How often what waits is tried again; 0: only on `flushQueue`. */
  flushEveryMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

export interface NativeTracker extends Tracker {
  /** Tries again what waited while the phone was offline (the app is back, every half minute). */
  flushQueue(): Promise<void>;
}

/** Takes the visitor, the session and the calls waiting off the phone. */
export function forgetNativeVisitor(storage: NativeStorage) {
  for (const key of ["visitor", "session", "session-at", "queue"] as const) storage.write(key, null);
}

/** A call that didn't get through, kept to try again. */
interface Queued {
  id: string;
  call: Exclude<TrackerCall, "i">;
  body: unknown;
  tries: number;
}

const QUEUE_MAX = 1000;
const FLUSH_EVERY_MS = 30_000;
/** Calls tried again together, at most. */
const FLUSH_BATCH = 50;
/** A call that failed this many times more is dropped. */
const RETRIES = 3;

/**
 * The phone app's tracker (ADR 0274): `createTracker` with the visitor and the session in the phone's preferences
 * file, and a queue there for what didn't get through (offline, the server unreachable), tried again every half minute
 * and when the app is back, three more times at most. The app tells it when it goes to the background and comes back
 * (`hidden`, `shown`) and what screen is on (`view`, the route's template).
 */
export function createNativeTracker(options: NativeTrackerOptions): NativeTracker {
  const { storage, device } = options;
  const now = options.now ?? Date.now;
  const queueMax = options.queueMax ?? QUEUE_MAX;

  const readQueue = (): Queued[] => {
    try {
      const parsed: unknown = JSON.parse(storage.read("queue") ?? "[]");
      return Array.isArray(parsed) ? (parsed as Queued[]) : [];
    } catch {
      return [];
    }
  };
  const writeQueue = (queue: Queued[]) => storage.write("queue", queue.length > 0 ? JSON.stringify(queue) : null);

  let stopped = false;

  const sendOrKeep: TrackerSend = async (call, body) => {
    try {
      return await options.send(call, body);
    } catch (error) {
      // Who is signed in is said again on the next launch: only the rest waits.
      if (call !== "i" && !stopped) {
        const queue: Queued[] = [...readQueue(), { id: newTrackerId(), call: call as Queued["call"], body, tries: 0 }];
        writeQueue(queue.length > queueMax ? queue.slice(queue.length - queueMax) : queue);
      }
      throw error;
    }
  };

  const home: TrackerHome = {
    send: sendOrKeep,
    visitor() {
      let id = storage.read("visitor");
      if (!id) {
        id = newTrackerId();
        storage.write("visitor", id);
      }
      return id;
    },
    setVisitor: (id) => storage.write("visitor", id),
    session(timeoutMs) {
      const at = now();
      let id = storage.read("session");
      const last = Number(storage.read("session-at"));
      if (!id || !last || at - last > timeoutMs) {
        id = newTrackerId();
        storage.write("session", id);
      }
      storage.write("session-at", String(at));
      return id;
    },
    clearSession() {
      storage.write("session", null);
      storage.write("session-at", null);
    },
    resetVisitor() {
      forgetNativeVisitor(storage);
      const id = newTrackerId();
      storage.write("visitor", id);
      return id;
    },
    viewFields() {
      const screen = device.screen();
      return {
        referrer: "",
        queryString: "",
        screenWidth: Math.round(screen.width),
        screenHeight: Math.round(screen.height),
        platform: device.platform,
        osVersion: device.osVersion,
        ...(device.appVersion ? { appVersion: device.appVersion } : {}),
        ...(device.deviceModel ? { deviceModel: device.deviceModel } : {}),
      };
    },
    eventFields: () => ({ queryString: "", platform: device.platform }),
    now,
    ...(options.setTimer ? { setTimer: options.setTimer } : {}),
    ...(options.clearTimer ? { clearTimer: options.clearTimer } : {}),
  };

  const tracker = createTracker(home, options.sessionTimeoutMs ? { sessionTimeoutMs: options.sessionTimeoutMs } : {});

  let flushing = false;
  async function flushQueue() {
    if (flushing || stopped) return;
    flushing = true;
    try {
      const batch = readQueue().slice(0, FLUSH_BATCH);
      if (batch.length === 0) return;
      const results = await Promise.all(
        batch.map((item) =>
          options.send(item.call, item.body as never).then(
            () => true,
            () => false,
          ),
        ),
      );
      if (stopped) return;
      // What came in meanwhile stays; what went leaves; what failed again counts one more try.
      const done = new Set(batch.filter((_, i) => results[i]).map((item) => item.id));
      const failed = new Set(batch.filter((_, i) => !results[i]).map((item) => item.id));
      writeQueue(
        readQueue()
          .filter((item) => !done.has(item.id))
          .map((item) => (failed.has(item.id) ? { ...item, tries: item.tries + 1 } : item))
          .filter((item) => item.tries <= RETRIES),
      );
    } finally {
      flushing = false;
    }
  }

  const every = options.flushEveryMs ?? FLUSH_EVERY_MS;
  const interval = every > 0 ? setInterval(() => void flushQueue(), every) : null;
  void flushQueue();

  return {
    ...tracker,
    shown() {
      tracker.shown();
      void flushQueue();
    },
    stop() {
      stopped = true;
      tracker.stop();
      if (interval) clearInterval(interval);
      // Turned off: what waited doesn't go either.
      writeQueue([]);
    },
    flushQueue,
  };
}
