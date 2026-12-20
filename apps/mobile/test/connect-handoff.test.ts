import { expect, test } from "bun:test";
import { connectHandoff } from "../src/lib/connect-handoff";

test("a confirmed connection survives the server remount without spending the token twice", async () => {
  const transfer = connectHandoff(1000);
  let calls = 0;
  const result = transfer.start("https://one.example.com", "link", async () => {
    calls++;
    return true;
  });
  expect(transfer.take("https://two.example.com", "link")).toBeNull();
  expect(transfer.take("https://one.example.com", "other")).toBeNull();
  const resumed = transfer.take("https://one.example.com", "link");
  expect(resumed).toBe(result);
  expect(await resumed).toBe(true);
  expect(calls).toBe(1);
  expect(transfer.take("https://one.example.com", "link")).toBeNull();
});

test("a refused sign-in is handed over as a refusal, and abandoned links expire", async () => {
  const transfer = connectHandoff(1);
  const server = "https://one.example.com";
  await transfer.start(server, "first", async () => true);
  await transfer.start(server, "second", async () => false);
  expect(transfer.take(server, "first")).toBeNull();
  expect(await transfer.take(server, "second")).toBe(false);
  await transfer.start(server, "abandoned", async () => true);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(transfer.take(server, "abandoned")).toBeNull();
});
