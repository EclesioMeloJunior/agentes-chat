/**
 * Sends paced per session (ADR 0262, addendum on pacing): every send the app asks for goes into the session's queue in
 * memory and leaves it one at a time, a pause apart, so a burst from the app never reaches WhatsApp as a burst. When
 * the app asks faster than a person would write, the pause grows; past what reads as spam (`LIMITS`), the session's
 * sends are held for a while, longer each time it happens again, and stay queued meanwhile. WhatsApp's own refusal of a
 * send (its 429) holds the session the same way, the message kept at the head of the queue.
 *
 * The request waits for its send a few seconds (`answerWithinMs`): sent by then, it answers the message's id as
 * before; still queued, it answers its place and when it should leave. Nothing in the queue is written to disk, so a
 * restart loses what was waiting; a message waiting past `maxAgeMs` is dropped.
 */
import { isRateLimit, NotConnectedError, type Picture, QueueFullError, type SessionState } from "./http.ts";

export interface OutboxLimits {
  /** The pause between two sends of a session. */
  gapMs: number;
  /** Past this many asks in a minute, the pause is `busyGapMs`. */
  busyPerMinute: number;
  busyGapMs: number;
  /** Past any of these, the session's sends are held (`holdMs`): asks in a minute, in an hour, to one chat in a minute. */
  abusePerMinute: number;
  abusePerHour: number;
  abuseSameChatPerMinute: number;
  /** How long each hold lasts, the next one longer, the last repeated; back to the first after `strikeResetMs` calm. */
  holdMs: readonly number[];
  strikeResetMs: number;
  /** A session's queue takes no more than this many messages, or bytes of words and pictures. */
  queueMax: number;
  queueBytesMax: number;
  /** A message still waiting after this long is dropped. */
  maxAgeMs: number;
  /** How long the request waits for its send before it answers that it is queued. */
  answerWithinMs: number;
  /** While the session is not open, how often the queue looks again. */
  notOpenRetryMs: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * A person writes a message every few seconds at most; an app that asks for twenty in a minute, ten to one chat, or 150
 * in an hour is spamming, and WhatsApp bans numbers that send like that.
 */
export const LIMITS: OutboxLimits = {
  gapMs: 1_500,
  busyPerMinute: 6,
  busyGapMs: 6_000,
  abusePerMinute: 20,
  abusePerHour: 150,
  abuseSameChatPerMinute: 10,
  holdMs: [5 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR],
  strikeResetMs: 2 * HOUR,
  queueMax: 500,
  queueBytesMax: 128 * 1024 * 1024,
  maxAgeMs: 6 * HOUR,
  answerWithinMs: 8_000,
  notOpenRetryMs: 10_000,
};

export type SendOutcome =
  | { status: "sent"; id: string }
  | {
      status: "queued";
      /** The queued message's own id, not WhatsApp's. */
      ticket: string;
      /** Its place in the queue, 1 first. */
      position: number;
      /** When it should leave (ISO), at the current pace. */
      sendAfter: string;
      /** The session's sends are held for asking too fast (or WhatsApp refused one). */
      held: boolean;
    };

export interface OutboxStatus {
  queued: number;
  /** Until when sends are held (ISO), or null. */
  heldUntil: string | null;
  /** Asks in the last minute and hour. */
  lastMinute: number;
  lastHour: number;
}

export interface Clock {
  now(): number;
  /** Runs `fn` after `ms`; the function returned cancels it. */
  after(ms: number, fn: () => void): () => void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  after: (ms, fn) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
};

/** What the queue needs of the sessions. */
export interface Sender {
  state(id: string): SessionState;
  send(id: string, to: string, text: string, picture?: Picture): Promise<{ id: string }>;
}

interface Waiter {
  resolve(outcome: SendOutcome): void;
  reject(error: unknown): void;
}

interface Item {
  ticket: string;
  to: string;
  text: string;
  picture?: Picture;
  at: number;
  bytes: number;
  /** The request still waiting for this send, or null once it was told it is queued. */
  waiter: Waiter | null;
}

interface Lane {
  queue: Item[];
  bytes: number;
  /** When each ask came, the last hour. */
  asks: number[];
  /** When each ask to a chat came, the last minute. */
  byChat: Map<string, number[]>;
  lastSentAt: number;
  holdUntil: number;
  strikes: number;
  lastStrikeAt: number;
  cancel: (() => void) | null;
  sending: boolean;
}

export interface Outbox {
  /** Throws `NotConnectedError` unless the session is open, `QueueFullError` when its queue is full. */
  send(id: string, to: string, text: string, picture?: Picture): Promise<SendOutcome>;
  status(id: string): OutboxStatus;
  /** Forgets a session's queue (a logout). */
  drop(id: string): void;
}

export function createOutbox(sender: Sender, limits: OutboxLimits = LIMITS, clock: Clock = realClock): Outbox {
  const lanes = new Map<string, Lane>();
  let tickets = 0;

  const laneOf = (id: string): Lane => {
    let lane = lanes.get(id);
    if (!lane) {
      lane = {
        queue: [],
        bytes: 0,
        asks: [],
        byChat: new Map(),
        lastSentAt: 0,
        holdUntil: 0,
        strikes: 0,
        lastStrikeAt: 0,
        cancel: null,
        sending: false,
      };
      lanes.set(id, lane);
    }
    return lane;
  };

  const forgetOld = (lane: Lane, now: number) => {
    while (lane.asks.length && (lane.asks[0] ?? 0) <= now - HOUR) lane.asks.shift();
    for (const [chat, times] of lane.byChat) {
      while (times.length && (times[0] ?? 0) <= now - MINUTE) times.shift();
      if (!times.length) lane.byChat.delete(chat);
    }
  };

  const lastMinute = (lane: Lane, now: number) => lane.asks.filter((t) => t > now - MINUTE).length;

  const unschedule = (lane: Lane) => {
    lane.cancel?.();
    lane.cancel = null;
  };

  /** Holds the session's sends, longer each time within `strikeResetMs`. */
  const hold = (lane: Lane, now: number, why: string) => {
    if (now - lane.lastStrikeAt > limits.strikeResetMs) lane.strikes = 0;
    const ms = limits.holdMs[Math.min(lane.strikes, limits.holdMs.length - 1)] ?? HOUR;
    lane.strikes++;
    lane.lastStrikeAt = now;
    lane.holdUntil = Math.max(lane.holdUntil, now + ms);
    unschedule(lane);
    // No id, number or words: only why, and for how long.
    console.warn("whatsapp sidecar: sends held", why, `${Math.round(ms / 1000)}s`, `queued ${lane.queue.length}`);
  };

  /** The pause before the next send: longer while the app asks fast, or right after a hold. */
  const gapOf = (lane: Lane, now: number) =>
    lastMinute(lane, now) > limits.busyPerMinute || (lane.strikes > 0 && now - lane.lastStrikeAt < limits.strikeResetMs)
      ? limits.busyGapMs
      : limits.gapMs;

  const readyAt = (lane: Lane, now: number) => Math.max(lane.holdUntil, lane.lastSentAt + gapOf(lane, now), now);

  const queuedOutcome = (lane: Lane, item: Item, now: number): SendOutcome => {
    const index = Math.max(0, lane.queue.indexOf(item));
    return {
      status: "queued",
      ticket: item.ticket,
      position: index + 1,
      sendAfter: new Date(readyAt(lane, now) + index * gapOf(lane, now)).toISOString(),
      held: lane.holdUntil > now,
    };
  };

  const remove = (lane: Lane, item: Item) => {
    const at = lane.queue.indexOf(item);
    if (at < 0) return;
    lane.queue.splice(at, 1);
    lane.bytes -= item.bytes;
  };

  const later = (id: string, lane: Lane, ms: number) => {
    unschedule(lane);
    lane.cancel = clock.after(Math.max(0, ms), () => {
      lane.cancel = null;
      pump(id, lane);
    });
  };

  const pump = (id: string, lane: Lane) => {
    if (lane.sending || lane.cancel || lanes.get(id) !== lane) return;
    const now = clock.now();
    const expired = lane.queue.filter((item) => now - item.at > limits.maxAgeMs);
    for (const item of expired) {
      remove(lane, item);
      item.waiter?.reject(new Error("expired"));
    }
    if (expired.length) console.warn("whatsapp sidecar: queued sends dropped", `expired ${expired.length}`);
    const item = lane.queue[0];
    if (!item) return;
    const ready = readyAt(lane, now);
    if (ready > now) return later(id, lane, ready - now);
    if (sender.state(id) !== "open") return later(id, lane, limits.notOpenRetryMs);
    lane.sending = true;
    lane.lastSentAt = now;
    sender
      .send(id, item.to, item.text, item.picture)
      .then(
        (sent) => {
          remove(lane, item);
          item.waiter?.resolve({ status: "sent", id: sent.id });
        },
        (error: unknown) => {
          // Kept at the head of the queue: WhatsApp asked to slow down, or the session closed under it.
          if (isRateLimit(error)) return hold(lane, clock.now(), "whatsapp_rate_limit");
          if (error instanceof NotConnectedError) return;
          remove(lane, item);
          if (item.waiter) item.waiter.reject(error);
          else console.error("whatsapp sidecar: queued send failed", error instanceof Error ? error.name : "unknown");
        },
      )
      .finally(() => {
        lane.sending = false;
        pump(id, lane);
      });
  };

  return {
    async send(id, to, text, picture) {
      if (sender.state(id) !== "open") throw new NotConnectedError();
      const lane = laneOf(id);
      const now = clock.now();
      forgetOld(lane, now);
      const bytes = text.length * 2 + (picture?.bytes.length ?? 0);
      if (lane.queue.length >= limits.queueMax || lane.bytes + bytes > limits.queueBytesMax)
        throw new QueueFullError(Math.max(1, Math.ceil((readyAt(lane, now) - now) / 1000) + 60));

      lane.asks.push(now);
      const toChat = lane.byChat.get(to) ?? [];
      toChat.push(now);
      lane.byChat.set(to, toChat);
      if (now >= lane.holdUntil) {
        if (lastMinute(lane, now) > limits.abusePerMinute) hold(lane, now, "per_minute");
        else if (lane.asks.length > limits.abusePerHour) hold(lane, now, "per_hour");
        else if (toChat.length > limits.abuseSameChatPerMinute) hold(lane, now, "same_chat");
      }

      const item: Item = { ticket: `q${(++tickets).toString(36)}`, to, text, picture, at: now, bytes, waiter: null };
      const answer = new Promise<SendOutcome>((resolve, reject) => {
        let stop = () => {};
        const settle = () => {
          stop();
          item.waiter = null;
        };
        item.waiter = {
          resolve: (outcome) => {
            settle();
            resolve(outcome);
          },
          reject: (error) => {
            settle();
            reject(error);
          },
        };
        stop = clock.after(limits.answerWithinMs, () => {
          item.waiter = null;
          resolve(queuedOutcome(lane, item, clock.now()));
        });
      });
      lane.queue.push(item);
      lane.bytes += bytes;
      pump(id, lane);
      return answer;
    },

    status(id) {
      const lane = lanes.get(id);
      const now = clock.now();
      if (!lane) return { queued: 0, heldUntil: null, lastMinute: 0, lastHour: 0 };
      forgetOld(lane, now);
      return {
        queued: lane.queue.length,
        heldUntil: lane.holdUntil > now ? new Date(lane.holdUntil).toISOString() : null,
        lastMinute: lastMinute(lane, now),
        lastHour: lane.asks.length,
      };
    },

    drop(id) {
      const lane = lanes.get(id);
      if (!lane) return;
      unschedule(lane);
      lanes.delete(id);
      for (const item of lane.queue) item.waiter?.reject(new NotConnectedError());
    },
  };
}
