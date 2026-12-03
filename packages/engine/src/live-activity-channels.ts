import type { ApnsTarget, LiveActivityChannelResult, PushResult, PushSender } from "@agenteschat/adapters";
import { and, asc, type Database, type Executor, eq, inArray, lte, schema, sql } from "@agenteschat/db";

const { liveActivityChannels } = schema;

/**
 * The broadcast channels of Live Activities (ADR 0210 addendum of 2026-12-01). An activity the server starts on a
 * channel is updated and ended by a broadcast to that channel, which needs nothing back from the phone: it works with
 * the app suspended, closed or swiped away, where an activity's own push token reaches the server only while the app
 * runs. One channel per activity, opened right before its start and closed a while after its end, since Apple keeps
 * 10,000 per app. Every channel opened is recorded with the time it is closed at the latest, so none outlives what can
 * listen on it, whatever happens to its phone's row.
 */

/** A channel is closed this long after its activity's end: a phone away for a while still gets the end. */
export const LIVE_ACTIVITY_CHANNEL_GRACE_MS = 60 * 60_000;
/**
 * Nothing listens on a channel past this: the system ends an activity 8 hours after it started and keeps it at most 4
 * more on the Lock Screen. Every channel is closed then at the latest.
 */
export const LIVE_ACTIVITY_CHANNEL_MAX_MS = 12 * 3600_000;
/** A close that may work later is tried again this much later. */
export const LIVE_ACTIVITY_CHANNEL_RETRY_MS = 15 * 60_000;
/** Channels closed per sweep: the next sweep takes the rest. */
const SWEEP_BATCH = 200;

/** The app and environment a channel was opened for, as the senders take them. */
const targetOf = (row: { appId: string | null; apnsSandbox: boolean }): ApnsTarget => ({
  ...(row.appId ? { topic: row.appId } : {}),
  ...(row.apnsSandbox ? { sandbox: true } : {}),
});

/**
 * Opens a broadcast channel through `sender` and records it, to be closed `LIVE_ACTIVITY_CHANNEL_MAX_MS` on at the
 * latest. A failure (a sender that opens none, Apple's Broadcast capability off for the app, its channels all taken,
 * the network) is returned as is: the activity then gets a push token of its own. `relayInstanceId`: the push relay
 * opening one for an installation, the only one that may use or close it.
 */
export async function openLiveActivityChannel(
  db: Executor,
  sender: PushSender | null | undefined,
  target: { appId: string | null; sandbox: boolean; relayInstanceId?: string | null },
  now = new Date(),
): Promise<LiveActivityChannelResult> {
  const open = sender?.openLiveActivityChannel?.bind(sender);
  if (!open) return { ok: false, retryable: false, error: "this server opens no Live Activity channel" };
  const opened = await open(targetOf({ appId: target.appId, apnsSandbox: target.sandbox })).catch(
    (error: unknown): LiveActivityChannelResult => ({ ok: false, retryable: true, error: String(error) }),
  );
  if (!opened.ok) return opened;
  await db
    .insert(liveActivityChannels)
    .values({
      id: opened.channel,
      appId: target.appId,
      apnsSandbox: target.sandbox,
      relayInstanceId: target.relayInstanceId ?? null,
      createdAt: now,
      closeAt: new Date(now.getTime() + LIVE_ACTIVITY_CHANNEL_MAX_MS),
    })
    .onConflictDoNothing();
  return opened;
}

/**
 * Nothing will listen on these channels after `at` (their activity ended, or never started): each is closed then,
 * unless it was due sooner already. Unknown ones are ignored.
 */
export async function releaseLiveActivityChannels(db: Executor, channels: (string | null | undefined)[], at: Date) {
  const ids = [...new Set(channels.filter((c): c is string => typeof c === "string" && c.length > 0))];
  if (ids.length === 0) return;
  await db
    .update(liveActivityChannels)
    .set({ closeAt: sql`least(${liveActivityChannels.closeAt}, ${at.toISOString()}::timestamptz)` })
    .where(inArray(liveActivityChannels.id, ids));
}

/**
 * Closes one recorded channel through `sender` now and forgets it: closed, or gone already, or refused for good (a key
 * Apple refuses, an app this server no longer pushes to: trying again changes nothing). A failure that may pass keeps
 * it, due again `LIVE_ACTIVITY_CHANNEL_RETRY_MS` on.
 */
export async function closeLiveActivityChannel(
  db: Executor,
  sender: PushSender | null | undefined,
  row: typeof liveActivityChannels.$inferSelect,
  now = new Date(),
): Promise<PushResult> {
  const close = sender?.closeLiveActivityChannel?.bind(sender);
  const result: PushResult = close
    ? await close(row.id, targetOf(row)).catch(
        (error: unknown): PushResult => ({
          token: row.id,
          ok: false,
          unregistered: false,
          retryable: true,
          error: String(error),
        }),
      )
    : { token: row.id, ok: false, unregistered: false, retryable: true, error: "nothing here closes it now" };
  if (result.ok || result.unregistered || result.retryable === false) {
    await db.delete(liveActivityChannels).where(eq(liveActivityChannels.id, row.id));
  } else {
    await db
      .update(liveActivityChannels)
      .set({ closeAt: new Date(now.getTime() + LIVE_ACTIVITY_CHANNEL_RETRY_MS) })
      .where(eq(liveActivityChannels.id, row.id));
  }
  return result;
}

/**
 * Closes the channels whose time came (`closeAt`), oldest first: this server's own through `push`, the ones the push
 * relay opened for an installation through `relay` (the relay's own sender). Returns how many were closed or found
 * gone.
 */
export async function sweepLiveActivityChannels(
  deps: { db: Database; push?: PushSender | null; relay?: PushSender | null },
  now = new Date(),
): Promise<number> {
  const due = await deps.db
    .select()
    .from(liveActivityChannels)
    .where(lte(liveActivityChannels.closeAt, now))
    .orderBy(asc(liveActivityChannels.closeAt))
    .limit(SWEEP_BATCH);
  let closed = 0;
  for (const row of due) {
    const result = await closeLiveActivityChannel(deps.db, row.relayInstanceId ? deps.relay : deps.push, row, now);
    if (result.ok || result.unregistered) closed++;
  }
  return closed;
}

/** The recorded channels among `ids` that the push relay opened for `relayInstanceId`. */
export async function relayChannelsOf(db: Executor, relayInstanceId: string, ids: string[]) {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(liveActivityChannels)
    .where(and(eq(liveActivityChannels.relayInstanceId, relayInstanceId), inArray(liveActivityChannels.id, ids)));
}

/** How many channels the push relay holds open for `relayInstanceId`. */
export async function relayChannelCount(db: Executor, relayInstanceId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(liveActivityChannels)
    .where(eq(liveActivityChannels.relayInstanceId, relayInstanceId));
  return Number(row?.n ?? 0);
}
