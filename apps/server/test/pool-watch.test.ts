import { expect, test } from "bun:test";
import { createLogger } from "../src/logger";
import { watchPool } from "../src/pool-watch";

const log = createLogger("error");
const never = () => new Promise<void>(() => {});

function watched(input: { ping: () => Promise<void>; probe: () => Promise<void> }) {
  let at = 0;
  let exits = 0;
  const watch = watchPool({ ...input, log, exit: () => exits++, everyMs: 3_600_000, stuckMs: 60_000, now: () => at });
  return {
    check: async (atMs: number) => {
      at = atMs;
      await watch.check();
      watch.stop();
      return exits;
    },
  };
}

test("a pool unanswered past its time while the database answers alone: the process exits for a fresh one", async () => {
  const w = watched({ ping: async () => Promise.reject(new Error("CONNECTION_CLOSED")), probe: async () => {} });
  expect(await w.check(0)).toBe(0);
  expect(await w.check(59_000)).toBe(0);
  expect(await w.check(60_000)).toBe(1);
});

test("a ping that never answers counts as unanswered; one answer starts the count over", async () => {
  let up = false;
  const w = watched({ ping: async () => (up ? undefined : never()), probe: async () => {} });
  expect(await w.check(0)).toBe(0);
  up = true;
  expect(await w.check(30_000)).toBe(0);
  up = false;
  expect(await w.check(40_000)).toBe(0);
  expect(await w.check(90_000)).toBe(0);
  expect(await w.check(100_000)).toBe(1);
}, 20_000);

test("a database down for everyone is no stuck pool: a restart wouldn't bring it back", async () => {
  const down = async () => Promise.reject(new Error("ECONNREFUSED"));
  const w = watched({ ping: down, probe: down });
  expect(await w.check(0)).toBe(0);
  expect(await w.check(600_000)).toBe(0);
});
