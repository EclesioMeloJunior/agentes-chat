import { expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import type { ApiClient, Message } from "../src/index";
import { ApiError, keys, NetworkError, retryVoice, sendVoiceMessage, voiceLocalUrl } from "../src/index";
import { sendRetries } from "../src/lib/errors";

/** A recording sent through an API whose answers the test lists, in order: an Error is thrown, anything else goes. */
function setup(...answers: unknown[]) {
  const qc = new QueryClient();
  qc.setQueryData<Message[]>(keys.messages("o1", "c1"), []);
  const sent: string[] = [];
  const api = {
    voice: {
      send: async (_o: string, _c: string, input: { clientId: string; liveRef?: unknown; openThread?: boolean }) => {
        sent.push(JSON.stringify({ clientId: input.clientId, liveRef: input.liveRef, openThread: input.openThread }));
        const next = answers.shift();
        if (next instanceof Error) throw next;
        return { clipId: "clip-1" };
      },
    },
  } as unknown as ApiClient;
  const refused: unknown[] = [];
  const waits: number[] = [];
  const send = (over: Partial<Parameters<typeof sendVoiceMessage>[4]> = {}) =>
    sendVoiceMessage(
      api,
      qc,
      "o1",
      "c1",
      {
        blob: new Blob([new Uint8Array(8)], { type: "audio/webm" }),
        durationMs: 2000,
        peaks: [0.2],
        threadId: null,
        replyTo: null,
        language: "pt",
        text: "olha",
        ...over,
      },
      { me: { id: "u1" }, onRefused: (e) => refused.push(e), wait: async (n) => void waits.push(n) },
    );
  const list = () => qc.getQueryData<Message[]>(keys.messages("o1", "c1")) ?? [];
  return { send, sent, refused, waits, list };
}

const storageDown = () => new ApiError(500, "internal_error", "Something went wrong on our side");

test("a failure on the server's side is tried again by itself, and goes", async () => {
  const s = setup(storageDown(), new ApiError(503, "storage.unavailable", "The file storage didn't answer"));
  expect(await s.send()).toBe(true);
  expect(s.sent).toHaveLength(3);
  // The same clientId each time: the server stores it once.
  expect(new Set(s.sent).size).toBe(1);
  expect(s.refused).toEqual([]);
});

test("one that still fails keeps the recording on a failed row with why, and a retry sends the same take", async () => {
  const s = setup(storageDown(), storageDown(), storageDown());
  expect(await s.send()).toBe(false);
  const [row] = s.list();
  expect(row).toMatchObject({ local: "failed", body: "olha", sendFailure: { status: 500, code: "internal_error" } });
  expect(voiceLocalUrl(row?.clientId)).toBeTruthy();
  expect(s.refused).toHaveLength(1);
  expect(retryVoice(row?.clientId)).toBe(true);
  await new Promise((r) => setTimeout(r, 5));
  expect(s.list()[0]).toMatchObject({ local: "pending", meta: { voiceWaiting: false } });
  expect(s.list()[0]?.sendFailure).toBeUndefined();
  expect(s.sent).toHaveLength(4);
  expect(new Set(s.sent).size).toBe(1);
  // Gone once it went: nothing left to send again.
  expect(retryVoice(row?.clientId)).toBe(false);
});

test("a refusal is kept too, at once, never tried by itself", async () => {
  const s = setup(new ApiError(429, "voice_limit", "Too many voice messages"));
  expect(await s.send()).toBe(false);
  expect(s.sent).toHaveLength(1);
  expect(s.list()[0]).toMatchObject({ local: "failed", sendFailure: { code: "voice_limit" } });
});

test("no connection: it waits, and goes when it comes back", async () => {
  const s = setup(new NetworkError(new TypeError("Failed to fetch")));
  expect(await s.send()).toBe(true);
  expect(s.sent).toHaveLength(2);
  expect(s.list()[0]?.meta?.voiceWaiting).toBe(false);
});

test("what was selected in the file and the thread panel's reply go with it", async () => {
  const s = setup();
  await s.send({ liveRef: { artifactId: "a1", selection: { label: "C3" } }, openThread: true, threadId: "t1" });
  expect(JSON.parse(s.sent[0] ?? "{}")).toMatchObject({
    liveRef: { artifactId: "a1", selection: { label: "C3" } },
    openThread: true,
  });
});

test("only the server's own failures and its busy limit are tried again", () => {
  expect(sendRetries(storageDown())).toBe(true);
  expect(sendRetries(new ApiError(408, "timeout", "Timeout"))).toBe(true);
  expect(sendRetries(new ApiError(429, "rate_limited", "Slow down"))).toBe(true);
  expect(sendRetries(new ApiError(429, "voice_limit", "Too many"))).toBe(false);
  expect(sendRetries(new ApiError(409, "voice.plan", "Plan"))).toBe(false);
  expect(sendRetries(new TypeError("Failed to fetch"))).toBe(false);
  // The proxy's own answer while the server restarts waits for the connection instead (`sendWaits`).
  expect(sendRetries(new ApiError(502, "http_502", "Bad Gateway"))).toBe(false);
});
