import { afterEach, expect, jest, spyOn, test } from "bun:test";
import type { ApiClient } from "@agenteschat/client";
import { RETURN_WINDOW_MS, STARTUP_WINDOW_MS, type VitalsReport } from "@agenteschat/client/lib/vitals";
import { QueryClient } from "@tanstack/react-query";
import { app, resetAppState, to } from "./app-state";

const {
  countReconnect,
  countStartupFrom,
  markFirstFrame,
  markFirstRows,
  markInView,
  markLaunchedAt,
  markReady,
  startPerfReports,
} = await import("../src/lib/perf");

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  resetAppState();
});

/**
 * Fake timers, with `performance.now()` moving only as they advance. The first report waits for the launch's window
 * (`STARTUP_WINDOW_MS`) on that clock, from the module's load, and the fake timers' own clock starts back at zero: a
 * process slow to load the module (a busy CI machine) read the window as never over. Here it goes on from where the real
 * one was.
 */
function fakeTimersWithClock() {
  const at = performance.now();
  jest.useFakeTimers();
  let ahead = 0;
  spyOn(performance, "now").mockImplementation(() => at + ahead);
  return (ms: number) => {
    ahead += ms;
    jest.advanceTimersByTime(ms);
  };
}

test("the phone reports as its system, with its launch phase by phase; the notification shade is no return to the app, the background is", async () => {
  const advance = fakeTimersWithClock();
  const sent: VitalsReport[] = [];
  const api = { system: { reportVitals: async (r: VitalsReport) => void sent.push(r) } } as unknown as ApiClient;
  const qc = new QueryClient();
  countStartupFrom(() => ({ snapshot: { hit: true, bytes: 18_000, parseMs: 3.4 }, requests: 4 }));
  const stop = startPerfReports(api, qc);
  markFirstFrame();
  advance(1000);
  markReady();
  advance(2000);
  // Still on the splash: nothing yet.
  expect(sent).toEqual([]);
  markInView();
  markLaunchedAt();
  markFirstRows();
  advance(1000);
  // In use with its rows: the report waits for the launch's window to be over, its requests all counted.
  expect(sent).toEqual([]);
  advance(STARTUP_WINDOW_MS);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ platform: "ios" });
  expect(sent[0]?.coldStartMs).toBeNumber();
  expect(sent[0]?.firstRowsMs).toBeNumber();
  const startup = sent[0]?.startup;
  expect(startup).toMatchObject({
    warm: false,
    snapshotHit: true,
    snapshotBytes: 18_000,
    snapshotParseMs: 3,
    requestsFirst5s: 4,
  });
  for (const phase of ["bundleStartMs", "firstFrameMs", "readyMs", "launchedMs", "firstRowsMs"] as const)
    expect(startup?.[phase]).toBeNumber();
  // In order, as the launch went.
  expect(startup?.firstFrameMs as number).toBeLessThan(startup?.readyMs as number);
  expect(startup?.readyMs as number).toBeLessThan(startup?.launchedMs as number);

  to("inactive");
  to("active");
  to("background");
  await qc.fetchQuery({ queryKey: ["before"], queryFn: async () => 0 });
  to("active");
  countReconnect();
  for (const key of ["channels", "dms", "threads"]) await qc.fetchQuery({ queryKey: [key], queryFn: async () => 1 });
  advance(RETURN_WINDOW_MS);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({ platform: "ios", getsPerReturn: 3, reconnects: 1 });
  expect(sent[1]?.startup).toBeUndefined();
  stop();
  expect(app.listeners.size).toBe(0);
});
