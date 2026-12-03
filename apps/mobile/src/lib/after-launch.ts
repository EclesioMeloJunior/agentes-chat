/**
 * Work that can wait until the app is in front of the person: registering for push, the Live Activity, prefetching
 * conversations, the audio session, faces that move. Started together with the first screen, it competed with that
 * screen's first render and first data on the one JS thread; queued here, it runs once the launch splash has left
 * (`noteLaunched`) and the JS thread has a moment, or `AFTER_LAUNCH_CAP_MS` later at the latest.
 */

/** The longest anything waits for an idle moment once the app is in view. */
export const AFTER_LAUNCH_CAP_MS = 2500;

let launched = false;
const waiting = new Set<() => void>();

type Idle = (callback: () => void, options?: { timeout: number }) => number;
const requestIdle = (globalThis as { requestIdleCallback?: Idle }).requestIdleCallback;
const cancelIdle = (globalThis as { cancelIdleCallback?: (handle: number) => void }).cancelIdleCallback;

/** Runs `run` at the next idle moment (or after the cap); the returned function cancels it if it hasn't run. */
function whenIdle(run: () => void): () => void {
  if (requestIdle && cancelIdle) {
    const handle = requestIdle(run, { timeout: AFTER_LAUNCH_CAP_MS });
    return () => cancelIdle(handle);
  }
  const timer = setTimeout(run, 0);
  return () => clearTimeout(timer);
}

/** The launch splash has left: what waited starts, one idle moment at a time. */
export function noteLaunched(): void {
  if (launched) return;
  launched = true;
  const now = [...waiting];
  waiting.clear();
  for (const run of now) run();
}

/** Whether the app has launched (outside React). */
export const hasLaunched = (): boolean => launched;

/**
 * Runs `fn` after the launch, at an idle moment; at once (at the next idle moment) when the app has already launched.
 * Returns a function that cancels it, for an effect's cleanup.
 */
export function afterLaunch(fn: () => void): () => void {
  let cancelIdleRun: (() => void) | null = null;
  let done = false;
  const start = () => {
    cancelIdleRun = whenIdle(() => {
      if (done) return;
      done = true;
      fn();
    });
  };
  if (launched) start();
  else waiting.add(start);
  return () => {
    done = true;
    waiting.delete(start);
    cancelIdleRun?.();
  };
}
