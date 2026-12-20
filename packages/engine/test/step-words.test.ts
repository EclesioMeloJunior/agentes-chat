import { afterEach, expect, test } from "bun:test";
import { executeRun, holdStepWords, takeStepWords } from "../src";
import { type Fixture, setup } from "./fixtures";

let f: Fixture | undefined;
afterEach(async () => {
  await f?.close();
  f = undefined;
});

test("a run that ends with step words no call took leaves none held", async () => {
  f = await setup();
  const runId = crypto.randomUUID();
  holdStepWords(runId, "Reading the logs first.");
  await executeRun(f.jobDeps, runId, { finalAttempt: true });
  expect(takeStepWords(runId)).toBeUndefined();
});
