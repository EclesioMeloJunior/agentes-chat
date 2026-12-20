import { expect, test } from "bun:test";
import { timingReport } from "../pictures/timing";

test("a full walk saves only timing lines, once, after measuring the third return", () => {
  const reports: string[] = [];
  const record = timingReport("tour.done", (value) => reports.push(value));
  const lines = ["[perf] chatPush {}", "[perf] tour.back2 {}", "[perf] chatPush {}", "[perf] tour.back3 {}"];
  for (const line of [null, 3, "[pictures] ready", ...lines]) record?.(line);
  expect(reports).toEqual([]);
  record?.("[perf] tour.done 14");
  record?.("[perf] tour.done 14");
  expect(reports).toEqual([lines.concat("[perf] tour.done 14", "").join("\n")]);
});

test("recording ends at the second return and normal launches collect nothing", () => {
  const reports: string[] = [];
  const save = (value: string) => reports.push(value);
  for (const other of [null, undefined, true, "tour.back1"]) expect(timingReport(other, save)).toBeUndefined();
  const record = timingReport("tour.back2", save);
  record?.("[perf] tour.back1 {}");
  record?.("[perf] tour.back2 {}");
  record?.("[perf] tour.done 14");
  expect(reports).toEqual(["[perf] tour.back1 {}\n[perf] tour.back2 {}\n"]);
});
