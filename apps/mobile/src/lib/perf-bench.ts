import { requireOptionalNativeModule } from "expo";
import { Linking, Platform, Settings } from "react-native";
import { router } from "@/ui/navigation";

/**
 * Builds made to measure the app (the iOS Simulator build in CI sets EXPO_PUBLIC_PERF_LOG; store builds never do) run
 * with nobody at the screen: a connect link with a token signs in on its own (`app/connect.tsx`), a conversation logs
 * how long it took to show, and one opened from a link with `bench=1` then scrolls itself up and back down, logging its
 * frame times. Each result is one `[perf] <name> <value>` line in the device log, read by the measuring script. With
 * the flag off none of this runs, and the bundler drops it as dead code.
 */
export const PERF_BENCH = process.env.EXPO_PUBLIC_PERF_LOG === "1";

type Now = { now(): number };
const now = () => (globalThis.performance as unknown as Now).now();

/** One `[perf]` line: a number rounded to the millisecond, anything else as JSON. */
export function logPerf(name: string, value: unknown) {
  if (!PERF_BENCH) return;
  console.log(`[perf] ${name} ${typeof value === "number" ? Math.round(value) : JSON.stringify(value)}`);
}

export interface FrameStats {
  frames: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  /** Frames that took longer than 25 ms (a dropped frame at 60 Hz, with some room). */
  over25: number;
  /** Frames that took longer than 50 ms (a visible hitch). */
  over50: number;
  durationMs: number;
}

/** What a run of frame intervals (ms between one frame and the next) says. */
export function frameStats(intervals: readonly number[]): FrameStats {
  const sorted = [...intervals].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  const total = intervals.reduce((sum, ms) => sum + ms, 0);
  const round = (ms: number) => Math.round(ms * 10) / 10;
  return {
    frames: intervals.length,
    avgMs: round(intervals.length ? total / intervals.length : 0),
    p50Ms: round(at(0.5)),
    p95Ms: round(at(0.95)),
    maxMs: round(sorted[sorted.length - 1] ?? 0),
    over25: intervals.filter((ms) => ms > 25).length,
    over50: intervals.filter((ms) => ms > 50).length,
    durationMs: Math.round(total),
  };
}

/** A conversation link with `bench=1` arrived (at launch or while the app ran): its list scrolls once it shows. */
let benchAsked = false;
if (PERF_BENCH) {
  const note = (url: string | null | undefined) => {
    if (url?.includes("bench=1")) benchAsked = true;
  };
  void Linking.getInitialURL().then(note);
  Linking.addEventListener("url", ({ url }) => note(url));
}

/**
 * A measuring build launched with `-perfOpen <app link>` (the Simulator's launch arguments land in the app's defaults,
 * which `Settings` reads) opens that link a moment after launch, inside the app: a link opened from outside waits for a
 * tap on the system's "Open with" question, and nobody is there to tap. A conversation's link with `bench=1` also asks
 * for the scripted scroll.
 */
const LAUNCH_OPEN_DELAY_MS = 4000;
if (PERF_BENCH && Platform.OS === "ios") {
  let url: unknown = null;
  try {
    url = Settings.get("perfOpen");
  } catch {
    url = null;
  }
  if (typeof url === "string" && url.startsWith("agenteschat://")) {
    const link = url;
    if (link.includes("bench=1")) benchAsked = true;
    setTimeout(() => {
      try {
        router.navigate(link.replace("agenteschat://", "/") as never);
      } catch (error) {
        logPerf("openFailed", String(error));
      }
    }, LAUNCH_OPEN_DELAY_MS);
  }
}

/** A scrollable list as the bench drives it. */
export interface BenchList {
  getState(): { scroll: number };
  scrollToOffset(params: { offset: number; animated?: boolean }): unknown;
}

/** How far up the scripted scroll goes, and how fast (points per frame: about 2400 points a second at 60 Hz). */
const BENCH_DISTANCE = 8000;
const BENCH_SPEED = 40;
/** Time for the opening to settle before the scroll starts. */
const BENCH_DELAY_MS = 1500;

/** Scrolls `list` up by `BENCH_DISTANCE` and back at `BENCH_SPEED`, then logs its frame intervals as `name`. */
export function benchScroll(list: BenchList, name: string) {
  const start = list.getState().scroll;
  const top = Math.max(0, start - BENCH_DISTANCE);
  const intervals: number[] = [];
  let offset = start;
  let direction = -1;
  let last = 0;
  const step = (time: number) => {
    if (last) intervals.push(time - last);
    last = time;
    offset += direction * BENCH_SPEED;
    if (direction < 0 && offset <= top) {
      offset = top;
      direction = 1;
    }
    if (direction > 0 && offset >= start) {
      list.scrollToOffset({ offset: start, animated: false });
      logPerf(name, frameStats(intervals));
      return;
    }
    list.scrollToOffset({ offset, animated: false });
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** When the conversation's list started (its first render): the opening is timed from here. */
let openingAt = 0;
export function noteChatOpening() {
  if (PERF_BENCH) openingAt = now();
}

/**
 * The moments of a conversation's opening (`markChatOpening`), each the first time it happened, as the clock read
 * then. A new screen starts them over (`noteChatScreen`); they are logged once, with `chatOpen`, as `chatOpenStages`.
 * In the order they come: the screen's first render (`screen`), its hooks one after another (`data`, `rows`, `follow`,
 * `send`, `actions`, then `hooks` once they are all done), its pieces as React reaches them (`wall`, `header`, `body`,
 * `dock`, `composer`, `voice`, then `renderEnd`), its commit (`commitStart`, the first layout effect; `screenCommit`,
 * the last), the header's pill drawn right after it (`pill`), the end of that task (`taskEnd`: when the push can start)
 * and the next frame (`frame`); then the list, mounted a moment later (`listUp`, `list`, `firstRow`, and `listTask` when
 * the task that drew its first rows ends) and its placing (`atRead`, `rowsComplete`, `ready`, `reveal`, `shown`).
 */
let openingStages: Record<string, number> = {};
/** What the opening measured on its way (how far from its end the list was at each look), logged as `chatOpenValues`. */
let openingValues: Record<string, number | null> = {};

// The system may keep a pressed row visible for the whole push. Time from the navigation request, including
// routing and the screen's first task, separately from the list's own measurements. Never log a conversation id.
let requested: { channelId: string; at: number; route?: string } | null = null;
const sampler =
  PERF_BENCH && Platform.OS === "ios"
    ? requireOptionalNativeModule<{ measureChatPush?: () => void }>("ChatEdge")
    : null;
export function noteChatPush(channelId: string) {
  if (!PERF_BENCH) return;
  requested = { channelId, at: now() };
  sampler?.measureChatPush?.();
}

export function noteChatRoute(route: string) {
  if (PERF_BENCH && requested) requested.route = route;
}

/** The conversation's screen drew for the first time: a new opening's moments start here. */
export function noteChatScreen(channelId: string) {
  if (!PERF_BENCH) return;
  const screen = now();
  openingStages = { screen };
  // A cancelled navigation, then a deep link or a peek at the same conversation, is not a slow tap.
  openingValues = {};
  if (requested?.channelId === channelId && screen - requested.at < 5000) {
    openingStages.request = requested.at;
    openingValues.direct = requested.route === "direct" ? 1 : 0;
    if (requested.route) openingValues[requested.route] = 1;
  }
  requested = null;
}

/** A value the opening measured (`chatOpenValues`), the first one kept. */
export function noteChatOpeningValue(name: string, value: number | null | undefined) {
  if (!PERF_BENCH || name in openingValues) return;
  openingValues[name] = value === undefined || value === null ? null : Math.round(value * 10) / 10;
}

/** A moment of the opening (the list ready, its read place settled, the reveal asked...), kept the first time only. */
export function markChatOpening(stage: string) {
  if (!PERF_BENCH || openingStages[stage] !== undefined) return;
  openingStages[stage] = now();
}

/**
 * Marks `task` once the task running now has ended, and `frame` at the next frame. React Native hands the views a task
 * committed to the system only when that task is over (with whatever was drawn synchronously after the commit), so
 * `task` is when a push can start, however soon the commit itself came.
 */
export function markChatOpeningAfter(task: string, frame: string) {
  if (!PERF_BENCH) return;
  setTimeout(() => markChatOpening(task), 0);
  requestAnimationFrame(() => markChatOpening(frame));
}

/** The opening's moments in ms from the list's first render (`noteChatOpening`), the screen's own before it. */
function openingStagesFrom(from: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [stage, at] of Object.entries(openingStages)) out[stage] = Math.round(at - from);
  return out;
}

/** The conversation's list is in view: logs how long it took, and scrolls it when a bench link asked. */
export function chatShown(list: BenchList | null | undefined) {
  if (!PERF_BENCH) return;
  if (openingAt) {
    const shownAt = now();
    markChatOpening("shown");
    logPerf("chatOpen", shownAt - openingAt);
    logPerf("chatOpenStages", openingStagesFrom(openingAt));
    if (openingStages.request !== undefined) logPerf("chatPush", openingStagesFrom(openingStages.request));
    logPerf("chatOpenValues", openingValues);
  }
  openingAt = 0;
  openingStages = {};
  openingValues = {};
  if (!benchAsked || !list) return;
  benchAsked = false;
  setTimeout(() => benchScroll(list, "chatScroll"), BENCH_DELAY_MS);
}
