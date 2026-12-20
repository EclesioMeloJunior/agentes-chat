import { expect, test } from "bun:test";
import { COMPATIBLE_MAX_TOOLS, ProviderError, toolCountRefusal, toolLimitOf } from "../src";

const CUSTOM = "custom:3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d:some-model";

test("toolLimitOf: APIs that speak Chat Completions for servers we don't know take a capped list, the others none", () => {
  expect(toolLimitOf(CUSTOM)).toBe(COMPATIBLE_MAX_TOOLS);
  expect(toolLimitOf("~anthropic/claude-sonnet-latest")).toBe(COMPATIBLE_MAX_TOOLS);
  expect(toolLimitOf("claude-sonnet-5-5")).toBeNull();
  expect(toolLimitOf("no-such-model")).toBeNull();
});

test("toolCountRefusal: the limit a refusal names, a number below what was sent, and null for other refusals", () => {
  const refused = (said: string, status = 400) =>
    new ProviderError(`provider rejected the request (${status}): ${said}`, false, status, undefined, said);
  expect(toolCountRefusal(refused("Too many tools: at most 150 per request"), 212)).toEqual({ max: 150 });
  expect(
    toolCountRefusal(
      refused("Invalid 'tools': array too long. Expected an array with maximum length 128, but got 200 instead."),
      200,
    ),
  ).toEqual({ max: 128 });
  // No number below what was sent: the caller picks one.
  expect(toolCountRefusal(refused("too many tools in the request"), 90)).toEqual({ max: null });
  expect(toolCountRefusal(refused("model not found"), 212)).toBeNull();
  expect(toolCountRefusal(refused("Too many tools: at most 150 per request", 500), 212)).toBeNull();
  // A reply that broke mid-stream was taken: nothing says the list was refused.
  const mid = refused("Too many tools: at most 150 per request");
  mid.partial = { inputTokens: null, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: null, outputChars: 3 };
  expect(toolCountRefusal(mid, 212)).toBeNull();
});
