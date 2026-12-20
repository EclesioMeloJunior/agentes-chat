import { afterEach, expect, test } from "bun:test";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import type { ApiClient, Me, Message } from "../src/index";
import { ApiError, flushOutbox, keys, NetworkError, outbox, postMessageMutation } from "../src/index";
import { SEND_SERVER_TRIES, sendRetryDelay, withServerTries } from "../src/lib/errors";

const internal = () => new ApiError(500, "internal_error", "Something went wrong on our side");
const busy = () => new ApiError(503, "server_busy", "Busy", undefined, 4_000);
const offline = () => new NetworkError(new TypeError("Failed to fetch"));

const copy = (clientId: string, over: Partial<Message> = {}): Message => ({
  id: `local-${clientId}`,
  channelId: "c1",
  threadId: null,
  author: { type: "person", id: "u1" },
  body: "oi",
  mentionedAgentIds: [],
  agentRunId: null,
  meta: {},
  clientId,
  local: "failed",
  createdAt: "2026-12-17T10:00:00.000Z",
  ...over,
});

/**
 * `chat.post` answering from `answers`, in order: an Error is thrown, anything else (or none left) is the server's
 * copy. Each post is kept as it reached the server.
 */
function server(...answers: unknown[]) {
  const posts: { clientId: string; attachments?: string[] }[] = [];
  const api = {
    chat: {
      post: async (_o: string, channelId: string, body: { clientId: string; attachments?: string[] }) => {
        posts.push({ clientId: body.clientId, ...(body.attachments ? { attachments: body.attachments } : {}) });
        const next = answers.shift();
        if (next instanceof Error) throw next;
        return { ...copy(body.clientId, { channelId }), id: `real-${body.clientId}`, local: undefined };
      },
    },
  } as unknown as ApiClient;
  return { api, posts };
}

const ids = (list: Message[] | undefined) => (list ?? []).map((m) => `${m.id}${m.local ? `:${m.local}` : ""}`);

afterEach(() => {
  for (const m of outbox.of("o1")) outbox.remove(m.clientId ?? "");
});

/** A message sent from the conversation: what the list showed at each wait between tries, and what `onFailed` heard. */
async function send(api: ApiClient) {
  const qc = new QueryClient();
  const key = keys.messages("o1", "c1");
  qc.setQueryData<Message[]>(key, []);
  const waits: { attempt: number; error: unknown; shown: string[] }[] = [];
  const failed: { error: unknown; waits: boolean }[] = [];
  const observer = new MutationObserver(
    qc,
    postMessageMutation(api, qc, "o1", "c1", {
      me: { id: "u1" },
      onFailed: (error, { waits }) => void failed.push({ error, waits }),
      wait: async (attempt, error) => void waits.push({ attempt, error, shown: ids(qc.getQueryData(key)) }),
    }),
  );
  await observer.mutate({ body: "oi", clientId: "k1" }).catch(() => {});
  return { list: () => qc.getQueryData<Message[]>(key), waits, failed };
}

test("a send the server failed on its side goes again by itself, the same clientId, still 'sending' meanwhile", async () => {
  const s = server(internal(), busy());
  const sent = await send(s.api);
  expect(s.posts.map((p) => p.clientId)).toEqual(["k1", "k1", "k1"]);
  expect(sent.waits.map((w) => [w.attempt, (w.error as ApiError).code])).toEqual([
    [0, "internal_error"],
    [1, "server_busy"],
  ]);
  // Never "Não enviada" between tries: the copy says it is on its way.
  expect(sent.waits.map((w) => w.shown)).toEqual([["local-k1:pending"], ["local-k1:pending"]]);
  expect(ids(sent.list())).toEqual(["real-k1"]);
  expect(sent.failed).toEqual([]);
});

test("one the server keeps failing turns 'Não enviada' after its tries, with why, and a retry is the person's", async () => {
  const s = server(...Array.from({ length: SEND_SERVER_TRIES + 1 }, internal));
  const sent = await send(s.api);
  expect(s.posts).toHaveLength(SEND_SERVER_TRIES + 1);
  expect(ids(sent.list())).toEqual(["local-k1:failed"]);
  expect(sent.list()?.[0]?.sendFailure).toMatchObject({ status: 500, code: "internal_error" });
  expect(outbox.has("k1")).toBe(false);
  expect(sent.failed.map((f) => f.waits)).toEqual([false]);
});

test("a refusal is the person's at once: never tried by itself", async () => {
  const s = server(new ApiError(409, "thread.archived", "The thread was archived"));
  const sent = await send(s.api);
  expect(s.posts).toHaveLength(1);
  expect(sent.waits).toEqual([]);
  expect(sent.list()?.[0]?.sendFailure).toMatchObject({ code: "thread.archived" });
});

test("no answer after a failure of the server's: it waits for the connection, not 'Não enviada'", async () => {
  const s = server(internal(), offline());
  const sent = await send(s.api);
  expect(s.posts).toHaveLength(2);
  expect(outbox.has("k1")).toBe(true);
  expect(ids(sent.list())).toEqual(["local-k1:failed"]);
  expect(sent.list()?.[0]?.sendFailure).toBeUndefined();
  expect(sent.failed.map((f) => f.waits)).toEqual([true]);
});

test("between tries: a moment, then longer; the server's Retry-After when it gave one, never past 15 s", () => {
  expect([0, 1, 2, 3, 9].map((n) => sendRetryDelay(n, internal()))).toEqual([1_000, 3_000, 8_000, 8_000, 8_000]);
  expect(sendRetryDelay(0, busy())).toBe(4_000);
  expect(sendRetryDelay(0, new ApiError(429, "rate_limited", "Slow down", undefined, 60_000))).toBe(15_000);
});

test("withServerTries throws what isn't the server's own failure as it came, and the last one past its tries", async () => {
  const cut = offline();
  let calls = 0;
  const quick = async () => {};
  await expect(
    withServerTries(async () => {
      calls++;
      throw cut;
    }, quick),
  ).rejects.toBe(cut);
  expect(calls).toBe(1);
  calls = 0;
  const last = internal();
  await expect(
    withServerTries(async () => {
      calls++;
      throw calls > SEND_SERVER_TRIES ? last : internal();
    }, quick),
  ).rejects.toBe(last);
  expect(calls).toBe(SEND_SERVER_TRIES + 1);
});

// ── The outbox ──────────────────────────────────────────────────────────────

const me = { user: { id: "u1" }, organizations: [] } as unknown as Me;

/** A cache signed in as u1 with the conversation's list holding `waiting`, which waits in the outbox. */
function waitingIn(waiting: Message) {
  const qc = new QueryClient();
  qc.setQueryData(keys.me, me);
  qc.setQueryData<Message[]>(keys.messages("o1", "c1"), [waiting]);
  outbox.add("o1", waiting);
  return qc;
}

const quick = async () => {};

test("a waiting message the server failed on its side, once back, is tried again by itself and goes", async () => {
  const qc = waitingIn(copy("k1"));
  const s = server(internal());
  const refused: unknown[] = [];
  expect(await flushOutbox(s.api, qc, "o1", (e) => refused.push(e), { wait: quick })).toBe(false);
  expect(s.posts).toHaveLength(2);
  expect(outbox.size).toBe(0);
  expect(refused).toEqual([]);
  expect(ids(qc.getQueryData(keys.messages("o1", "c1")))).toEqual(["real-k1"]);
});

/** Files kept on the device until they go up (the phone's), as the test's `ready` reads them. */
type Kept = { uri: string; ref?: { id: string; version: number } };
const keptOf = (m: Message) => (m.meta?.files as Kept[] | undefined) ?? [];

test("what a message needs first is done before it goes; what got done stays done when the connection drops", async () => {
  const qc = waitingIn(copy("k1", { meta: { files: [{ uri: "a.jpg" }, { uri: "b.jpg" }] } }));
  const uploads: string[] = [];
  let connection = true;
  const ready = async (local: Message, { keep }: { keep: (next: Message) => void }) => {
    const files = [...keptOf(local)];
    for (const [i, f] of files.entries()) {
      if (f.ref) continue;
      uploads.push(f.uri);
      if (f.uri === "b.jpg" && !connection) throw offline();
      files[i] = { ...f, ref: { id: `file-${f.uri}`, version: 1 } };
      keep({ ...local, meta: { ...local.meta, files: [...files] } });
    }
    return { ...local, meta: { artifacts: files.map((f) => f.ref) } };
  };
  const s = server();

  // The connection drops between the two files: it keeps waiting, the first one kept as up.
  connection = false;
  expect(await flushOutbox(s.api, qc, "o1", undefined, { ready })).toBe(true);
  expect(s.posts).toEqual([]);
  expect(keptOf(outbox.of("o1")[0] as Message).map((f) => f.ref?.id ?? null)).toEqual(["file-a.jpg", null]);

  // Back: only the second goes up, then the message with both.
  connection = true;
  expect(await flushOutbox(s.api, qc, "o1", undefined, { ready })).toBe(false);
  expect(uploads).toEqual(["a.jpg", "b.jpg", "b.jpg"]);
  expect(s.posts).toEqual([{ clientId: "k1", attachments: ["file-a.jpg", "file-b.jpg"] }]);
  expect(outbox.size).toBe(0);
  expect(ids(qc.getQueryData(keys.messages("o1", "c1")))).toEqual(["real-k1"]);
});

test("what a message needs first, refused, turns it 'Não enviada' with why and lets the rest go", async () => {
  const qc = waitingIn(copy("k1"));
  outbox.add("o1", copy("k2", { body: "e depois" }));
  qc.setQueryData<Message[]>(keys.messages("o1", "c1"), (list) => [...(list ?? []), copy("k2", { body: "e depois" })]);
  const tooLarge = new ApiError(413, "file.too_large", "Too large");
  const ready = async (local: Message) => {
    if (local.clientId === "k1") throw tooLarge;
    return local;
  };
  const s = server();
  const refused: unknown[] = [];
  expect(await flushOutbox(s.api, qc, "o1", (e) => refused.push(e), { ready })).toBe(false);
  expect(refused).toEqual([tooLarge]);
  expect(s.posts.map((p) => p.clientId)).toEqual(["k2"]);
  const list = qc.getQueryData<Message[]>(keys.messages("o1", "c1"));
  expect(ids(list)).toEqual(["local-k1:failed", "real-k2"]);
  expect(list?.[0]?.sendFailure).toMatchObject({ status: 413, code: "file.too_large" });
});
