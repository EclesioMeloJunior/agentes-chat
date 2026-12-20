import { afterEach, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import {
  CAPTCHA_OPEN_MAX_MS,
  CAPTCHA_OUTCOME_MS,
  captchaPhaseKey,
  captchaShownFor,
  noteCaptchaAttempt,
  resetCaptchaAttempts,
  useCaptchaFor,
} from "@agenteschat/client";
import { act, renderHook } from "@testing-library/react";

afterEach(resetCaptchaAttempts);

const at = { channelId: "c1", threadId: null };
const attempt = (phase: "solving" | "passed" | "needs_person" | "cancelled" | "failed", attemptId = "a1") => ({
  ...at,
  captcha: { attemptId, runId: "r1", agentId: "g1", phase },
});

test("a run's card follows its attempt: solving, then how it ended, for a moment", () => {
  noteCaptchaAttempt(attempt("solving"));
  const { result } = renderHook(() => useCaptchaFor({ runId: "r1", agentId: "g1" }));
  expect(result.current?.phase).toBe("solving");
  act(() => noteCaptchaAttempt(attempt("needs_person")));
  expect(result.current?.phase).toBe("needs_person");
  // The computer's view has no run: the agent's latest.
  expect(renderHook(() => useCaptchaFor({ agentId: "g1" })).result.current?.attemptId).toBe("a1");
  expect(renderHook(() => useCaptchaFor({ runId: "other", agentId: "g1" })).result.current).toBeNull();
});

test("a late start never hides the end it came after; a fallback's start replaces it", () => {
  noteCaptchaAttempt(attempt("failed"));
  noteCaptchaAttempt(attempt("solving"));
  expect(renderHook(() => useCaptchaFor({ runId: "r1", agentId: "g1" })).result.current?.phase).toBe("failed");
  noteCaptchaAttempt(attempt("solving", "a2"));
  expect(renderHook(() => useCaptchaFor({ runId: "r1", agentId: "g1" })).result.current?.attemptId).toBe("a2");
});

test("an outcome shows for a moment; an open attempt whose end went unheard goes after its deadline", () => {
  const base = { attemptId: "a", runId: "r", agentId: "g", channelId: "c", threadId: null, at: 0 };
  expect(captchaShownFor({ ...base, phase: "passed" }, 0)).toBe(CAPTCHA_OUTCOME_MS);
  expect(captchaShownFor({ ...base, phase: "solving" }, CAPTCHA_OPEN_MAX_MS)).toBe(0);
  expect(captchaPhaseKey("needs_person")).toBe("browser.watch.captcha.needsPerson");
});

test("the run's place stays where its start was heard (a run sealed into a thread mid-run)", () => {
  noteCaptchaAttempt({ channelId: "c1", threadId: "t1", captcha: attempt("solving").captcha });
  noteCaptchaAttempt(attempt("cancelled"));
  const { result } = renderHook(() => useCaptchaFor({ runId: "r1", agentId: "g1" }));
  expect(result.current).toMatchObject({ phase: "cancelled", threadId: "t1" });
  expect(captchaPhaseKey("cancelled")).toBe("browser.watch.captcha.cancelled");
});
