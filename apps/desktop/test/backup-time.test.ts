import { afterEach, expect, setSystemTime, test } from "bun:test";
import { backupFileName, lastNightAt } from "../src/ui/time";

afterEach(() => setSystemTime());

test("the last night's backup: today's 3:00 once it passed, else yesterday's, never ahead of the clock", () => {
  setSystemTime(new Date(2026, 9, 14, 13, 44));
  expect(lastNightAt()).toEqual(new Date(2026, 9, 14, 3, 0));
  setSystemTime(new Date(2026, 9, 14, 2, 30));
  expect(lastNightAt()).toEqual(new Date(2026, 9, 13, 3, 0));
  setSystemTime(new Date(2026, 9, 1, 1, 0));
  expect(lastNightAt()).toEqual(new Date(2026, 8, 30, 3, 0));
});

test("a backup's file name: its local date and time", () => {
  expect(backupFileName(new Date(2026, 9, 4, 3, 0, 0))).toBe("agentes-2026-10-04-030000.tar.gz");
  expect(backupFileName(new Date(2026, 11, 25, 10, 15, 7))).toBe("agentes-2026-12-25-101507.tar.gz");
});
