import { expect, mock, test } from "bun:test";
import { keys, type Message } from "@agenteschat/client";
import { QueryClient } from "@tanstack/react-query";

// The app's documents, in memory: what a path holds.
const disk = new Map<string, string>();
const uriOf = (parent: unknown, name?: string) =>
  name === undefined ? String(parent) : `${(parent as { uri?: string }).uri ?? String(parent)}/${name}`;
mock.module("expo-file-system", () => {
  class Directory {
    uri: string;
    constructor(parent: unknown, name: string) {
      this.uri = uriOf(parent, name);
    }
    get exists() {
      return true;
    }
    create() {}
  }
  class File {
    uri: string;
    constructor(parent: unknown, name?: string) {
      this.uri = uriOf(parent, name);
    }
    get exists() {
      return disk.has(this.uri);
    }
    textSync() {
      return disk.get(this.uri) ?? "";
    }
    write(text: string) {
      disk.set(this.uri, text);
    }
    delete() {
      disk.delete(this.uri);
    }
    // As in Expo SDK 58: `move` resolves once the file moved, a moment later; `moveSync` moves before it returns.
    async move(to: File) {
      await new Promise((done) => setTimeout(done, 5));
      this.moveSync(to);
    }
    moveSync(to: File) {
      disk.set(to.uri, disk.get(this.uri) ?? "");
      disk.delete(this.uri);
    }
    bytes() {
      return new Uint8Array();
    }
  }
  return { Directory, File, Paths: { document: "docs" } };
});
// The server's answers, one per upload, in order.
const answers: Response[] = [];
mock.module("../../src/lib/auth", () => ({
  authedFetch: async () => answers.shift() ?? new Response(null, { status: 202 }),
}));
mock.module("../../src/lib/server", () => ({ placeKey: () => "https://app.example.com" }));
mock.module("../../src/lib/server-choice", () => ({ serverOf: (place: string) => place }));
const reported: unknown[] = [];
mock.module("../../src/lib/error-reports", () => ({ reportError: (error: unknown) => void reported.push(error) }));

const { discardVoice, flushVoice, queueVoice, retryVoice } = await import("../../src/features/voice/outbox");

const answer = (status: number, error: { code: string; message: string }) =>
  new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json" } });
const take = (clientId: string) => ({
  clientId,
  orgId: "o1",
  channelId: "ch",
  threadId: null,
  replyTo: null,
  authorId: "u1",
  durationMs: 1200,
  peaks: [0.5],
  language: "pt",
  text: "olha isto",
});
const settle = () => new Promise((done) => setTimeout(done, 10));

test("a take the server refuses stays with its file and the server's answer, waits for a retry, or is let go", async () => {
  const qc = new QueryClient();
  qc.setQueryData<Message[]>(keys.messages("o1", "ch"), []);
  const bubble = (clientId: string) =>
    qc.getQueryData<Message[]>(keys.messages("o1", "ch"))?.find((m) => m.clientId === clientId);
  const refusals: string[] = [];
  const refused = (reason: string) => void refusals.push(reason);

  // Today's limit: kept, failed at once, saying the server's code; the recording stays on the phone.
  disk.set("tmp/a.m4a", "take");
  answers.push(answer(429, { code: "voice_limit", message: "Too many voice messages" }));
  queueVoice(qc, "tmp/a.m4a", take("a"), refused);
  // In the outbox before its first upload reads it.
  expect(disk.has("docs/voice-outbox/a.m4a")).toBe(true);
  await settle();
  expect(refusals).toEqual(["limit"]);
  expect(bubble("a")).toMatchObject({ local: "failed", sendFailure: { status: 429, code: "voice_limit" } });
  expect(bubble("a")?.meta?.sendError).toBeUndefined();
  expect(disk.has("docs/voice-outbox/a.m4a")).toBe(true);
  // A refused take never goes again by itself.
  await flushVoice(qc, refused);
  expect(answers).toHaveLength(0);
  expect(disk.get("docs/voice-outbox/index.json")).toContain('"refused":true');

  // "Tentar de novo": the same take goes again, now.
  retryVoice(qc, "a", refused);
  await settle();
  expect(bubble("a")?.meta?.voiceAccepted).toBe(true);
  expect(bubble("a")?.sendFailure).toBeUndefined();
  expect(disk.has("docs/voice-outbox/a.m4a")).toBe(false);

  // A failure on our side: said by the server's answer, never "HTTP 500", reported once for the take.
  disk.set("tmp/b.m4a", "take");
  answers.push(answer(500, { code: "internal_error", message: "Something went wrong on our side" }));
  answers.push(answer(500, { code: "internal_error", message: "Something went wrong on our side" }));
  queueVoice(qc, "tmp/b.m4a", take("b"), refused);
  await settle();
  await flushVoice(qc, refused);
  expect(bubble("b")).toMatchObject({ local: "failed", sendFailure: { status: 500, code: "internal_error" } });
  expect(bubble("b")?.meta?.sendError).toBeUndefined();
  expect(reported).toHaveLength(1);
  expect(disk.has("docs/voice-outbox/b.m4a")).toBe(true);

  // "Apagar gravação": the file and the bubble go, and what it carried comes back to the caller.
  expect(discardVoice(qc, "b")?.text).toBe("olha isto");
  expect(bubble("b")).toBeUndefined();
  expect(disk.has("docs/voice-outbox/b.m4a")).toBe(false);
  // Nothing waits: no timer left behind.
  await flushVoice(qc, refused);
});
