import { expect, test } from "bun:test";
import type { TFunction } from "i18next";
import { formatShortDate, formatTime, listTime } from "../src/lib/format";

const t = ((key: string) => (key === "common.yesterday" ? "Ontem" : key)) as unknown as TFunction;
/** A Wednesday afternoon, local time. */
const now = new Date(2026, 10, 25, 15, 0);
const at = (days: number, hour = 10) => new Date(2026, 10, 25 - days, hour, 5).toISOString();

test("a list's time: the clock today, Ontem, the short weekday this week, then the date", () => {
  expect(listTime(t, "pt-BR", at(0), now)).toBe(formatTime("pt-BR", at(0)));
  expect(listTime(t, "pt-BR", at(1), now)).toBe("Ontem");
  expect(listTime(t, "pt-BR", at(2), now)).toBe("seg");
  expect(listTime(t, "en", at(2), now)).toBe("Mon");
  expect(listTime(t, "pt-BR", at(9), now)).toBe(formatShortDate("pt-BR", at(9)));
  // Another year says it.
  const old = new Date(2025, 10, 3, 9, 0).toISOString();
  expect(listTime(t, "pt-BR", old, now)).toBe(formatShortDate("pt-BR", old, true));
});
