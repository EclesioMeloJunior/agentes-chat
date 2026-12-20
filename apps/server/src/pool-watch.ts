import type { Logger } from "./logger";

/** How long a `select 1` gets before a health check or the pool's watch takes it as unanswered. */
export const PING_WAIT_MS = 3_000;
/** How often the pool's watch asks. */
export const POOL_WATCH_MS = 15_000;
/** Unanswered on its pool this long while the database answers a connection of its own: the pool is stuck. */
export const POOL_STUCK_MS = 2 * 60_000;

/** Whether `ask` settles without an error within `ms`. Never throws; an answer that comes later is dropped. */
export const answersWithin = (ask: () => Promise<unknown>, ms: number) =>
  Promise.race([
    ask().then(
      () => true,
      () => false,
    ),
    Bun.sleep(ms).then(() => false),
  ]);

/**
 * Ends the process once its pool is stuck: its `select 1` unanswered for `POOL_STUCK_MS` while a new connection of
 * its own (`probe`) answers at once, so the database is up and only this process's connections aren't. A pool can end
 * up holding connections the database already ended, or a queue that never drains, and nothing inside it recovers; a
 * fresh process does (docker-compose's `restart: unless-stopped`). A database that is down too is left alone: a restart
 * wouldn't bring it back.
 */
export function watchPool(deps: {
  ping: () => Promise<unknown>;
  probe: () => Promise<unknown>;
  log: Pick<Logger, "error">;
  exit: () => void;
  everyMs?: number;
  stuckMs?: number;
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  const stuckMs = deps.stuckMs ?? POOL_STUCK_MS;
  let since: number | null = null;
  let asking = false;
  const check = async () => {
    if (asking) return;
    asking = true;
    try {
      if (await answersWithin(deps.ping, PING_WAIT_MS)) {
        since = null;
        return;
      }
      since ??= now();
      if (now() - since < stuckMs) return;
      if (!(await answersWithin(deps.probe, PING_WAIT_MS))) return;
      deps.log.error("the database answers, this process's connection pool doesn't: exiting for a fresh process", {
        stuckMs: now() - since,
      });
      deps.exit();
    } finally {
      asking = false;
    }
  };
  const timer = setInterval(() => void check(), deps.everyMs ?? POOL_WATCH_MS);
  timer.unref();
  return { check, stop: () => clearInterval(timer) };
}
