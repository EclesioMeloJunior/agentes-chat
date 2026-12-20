import { type ArtifactRef, keys, type LiveRef, type Message, parseResponse } from "@agenteschat/client";
import { deviceFailure, noAnswer, type SendFailure, sendFailureOf } from "@agenteschat/client/lib/errors";
import { upsertMessage } from "@agenteschat/client/lib/timeline";
import type { QueryClient } from "@tanstack/react-query";
import { Directory, File, Paths } from "expo-file-system";
import { authedFetch } from "@/lib/auth";
import { reportError } from "@/lib/error-reports";
import { placeKey } from "@/lib/server";
import { serverOf } from "@/lib/server-choice";
import { localVoiceMessage, retryDelayMs, uploadVerdict, voiceFields } from "./logic";

/**
 * Recordings on their way to the server. A recording lands in the app's documents the moment it is sent and stays
 * there, across restarts, until the server took it: no signal only delays it. Its bubble is an optimistic message
 * that the real one replaces by `clientId`.
 */
export interface VoiceSend {
  clientId: string;
  orgId: string;
  channelId: string;
  threadId: string | null;
  replyTo: string | null;
  authorId: string;
  /** File name in the folder (a path would go stale: iOS moves the app's container on updates). */
  file: string;
  durationMs: number;
  peaks: number[];
  language: string | null;
  /** What was typed beside the take: above the player in the same message. */
  text?: string;
  /** Files sent with it, already uploaded. */
  artifacts?: ArtifactRef[];
  /** In a live file's conversation (ADR 0199): what was selected in the file, the message's `meta.liveRef`. */
  liveRef?: LiveRef;
  createdAt: string;
  /** The server it was recorded on: it goes there, with that server's session, whichever is open (ADR 0154). */
  server?: string;
  /** Why the last try didn't go when the server never answered (the network's error), kept with the recording. */
  lastError?: string;
  /** The server's answer to the last try that failed, said on its "Não enviada" row. */
  failure?: SendFailure;
  /** The server refused it for good: it waits for "Tentar de novo" or "Apagar gravação", never for the timer. */
  refused?: boolean;
  tries?: number;
  /** The server took it: what's left is its own (the words, then the message). */
  accepted?: boolean;
}

export type VoiceRefusal = "limit" | "plan" | "refused" | "call";
/** The server refused a recording for good: why, and what it carried. The take stays on its row, file and all. */
export type OnVoiceRefused = (reason: VoiceRefusal, item: VoiceSend) => void;

const folder = () => new Directory(Paths.document, "voice-outbox");
const index = () => new File(folder(), "index.json");
let queue: VoiceSend[] | null = null;
let attempts = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
/** The cache the bubbles live in, once a flush ran (a failed try redraws its bubble there). */
let bubbles: QueryClient | null = null;
/** A flush asked for while one runs (a new recording): run once more when it ends, so nothing waits for the timer. */
let again = false;

function read(): VoiceSend[] {
  if (queue) return queue;
  try {
    const f = index();
    queue = f.exists ? (JSON.parse(f.textSync()) as VoiceSend[]) : [];
  } catch {
    queue = [];
  }
  return queue;
}

function write() {
  try {
    if (!folder().exists) folder().create({ intermediates: true });
    index().write(JSON.stringify(queue ?? []));
  } catch {
    // Not kept across a restart; it still goes while the app stays open.
  }
}

const listKeys = (item: Pick<VoiceSend, "orgId" | "channelId" | "threadId">) => [
  keys.messages(item.orgId, item.channelId),
  ...(item.threadId ? [keys.thread(item.orgId, item.channelId, item.threadId)] : []),
];

export function showBubble(qc: QueryClient, item: VoiceSend) {
  const local = localVoiceMessage(item);
  for (const key of listKeys(item)) {
    qc.setQueryData<Message[]>(key, (list) => (list ? upsertMessage(list, local) : list));
  }
}

export function removeBubble(qc: QueryClient, item: Pick<VoiceSend, "orgId" | "channelId" | "threadId" | "clientId">) {
  for (const key of listKeys(item)) {
    qc.setQueryData<Message[]>(key, (list) => list?.filter((m) => !(m.local && m.clientId === item.clientId)));
  }
}

/** Keeps why a try failed with the recording (the server's answer, or the network's error), and how many tries it
 * took so far; its bubble says so. */
function note(item: VoiceSend, why: string | SendFailure, refused = false) {
  const said = typeof why === "string" ? { lastError: why.slice(0, 200) } : { failure: why };
  queue = read().map((q) =>
    q.clientId === item.clientId
      ? { ...q, lastError: undefined, failure: undefined, ...said, refused, tries: (q.tries ?? 0) + 1 }
      : q,
  );
  write();
  const now = queue.find((q) => q.clientId === item.clientId);
  if (now && bubbles) showBubble(bubbles, now);
}

function forget(item: VoiceSend) {
  queue = read().filter((q) => q.clientId !== item.clientId);
  write();
  try {
    const f = new File(folder(), item.file);
    if (f.exists) f.delete();
  } catch {}
}

async function upload(item: VoiceSend) {
  const form = new FormData();
  // The app's fetch is Expo's, whose FormData takes a part that has `bytes()` (its filename and type from `name` and
  // `type`) and refuses React Native's `{ uri }` part: with one, every upload threw "Unsupported FormDataPart
  // implementation" and the recording waited on "Enviando…" for good.
  const recording = new File(folder(), item.file);
  form.append("file", {
    name: "voice.m4a",
    type: "audio/mp4",
    bytes: () => recording.bytes(),
  } as unknown as Blob);
  for (const [name, value] of voiceFields(item)) form.append(name, value);
  // The place it was recorded on (a server, or one of its accounts: ADR 0183): it goes out as that account.
  const place = item.server ?? placeKey();
  const res = await authedFetch(
    `${serverOf(place)}/api/app/organizations/${item.orgId}/channels/${item.channelId}/voice`,
    { method: "POST", body: form },
    place,
  );
  if (res.ok) return "done" as const;
  const error = await parseResponse(res).catch((e: unknown) => e);
  const failure = sendFailureOf(error) ?? { status: res.status, code: `http_${res.status}`, message: "" };
  const verdict =
    failure.code === "voice_limit" || failure.code === "voice.limit"
      ? ("limit" as const)
      : failure.code === "voice.plan"
        ? ("plan" as const)
        : uploadVerdict(res.status);
  // A failure on our side, once per take: a proxy's answer while the server restarts isn't one.
  if (res.status >= 500 && !item.failure && !noAnswer(error)) reportError(error, { where: "voice.upload" });
  note(item, failure, verdict !== "retry");
  return verdict;
}

/** Where an item's order matters: its conversation on its server (two conversations never wait on each other). */
const laneOf = (item: VoiceSend) => `${item.server ?? ""}|${item.orgId}|${item.channelId}|${item.threadId ?? ""}`;

/**
 * Sends what waits. Each conversation on each server is its own lane, sent oldest first and side by side with the
 * others: one that can't go now holds back only the ones after it in its lane, which must keep their order. (A
 * recording for a server out of reach, such as a team's own one behind a private network, used to hold back every
 * recording queued after it on every server, the network's timeout included: they all sat on "Enviando…".)
 */
export async function flushVoice(qc: QueryClient, onRefused: OnVoiceRefused) {
  if (flushing) {
    again = true;
    return;
  }
  flushing = true;
  again = false;
  bubbles = qc;
  if (timer) clearTimeout(timer);
  timer = null;
  const lanes = new Map<string, VoiceSend[]>();
  for (const item of read()) {
    const lane = laneOf(item);
    lanes.set(lane, [...(lanes.get(lane) ?? []), item]);
  }
  let held = false;
  try {
    await Promise.all(
      [...lanes.values()].map(async (items) => {
        for (const item of items) {
          if (item.refused) continue;
          const verdict = await upload(item).catch((error: unknown) => {
            // Once per take: a phone where recordings can't be read or sent says why.
            if (!item.tries && deviceFailure(error)) reportError(error, { where: "voice.upload" });
            note(item, error instanceof Error ? error.message : String(error));
            return "retry" as const;
          });
          if (verdict === "retry") {
            held = true;
            return;
          }
          if (verdict === "done") {
            forget(item);
            showBubble(qc, { ...item, accepted: true, lastError: undefined, failure: undefined, tries: 0 });
            continue;
          }
          onRefused(verdict === "limit" || verdict === "plan" ? verdict : "refused", item);
        }
      }),
    );
  } finally {
    flushing = false;
  }
  if (again) {
    void flushVoice(qc, onRefused);
    return;
  }
  if (held) {
    timer = setTimeout(() => void flushVoice(qc, onRefused), retryDelayMs(attempts));
    attempts++;
  } else {
    attempts = 0;
  }
}

/** "Tentar de novo" on a voice note that didn't go: back to "Enviando…" and tried now, not at the next timer. */
export function retryVoice(qc: QueryClient, clientId: string | null | undefined, onRefused: OnVoiceRefused) {
  if (!clientId) return;
  queue = read().map((q) =>
    q.clientId === clientId ? { ...q, tries: 0, refused: false, failure: undefined, lastError: undefined } : q,
  );
  write();
  const item = queue.find((q) => q.clientId === clientId);
  if (item) showBubble(qc, item);
  attempts = 0;
  void flushVoice(qc, onRefused);
}

/** "Apagar gravação" on a voice note that didn't go: its file and bubble go, and what it carried is returned. */
export function discardVoice(qc: QueryClient, clientId: string | null | undefined): VoiceSend | undefined {
  const item = read().find((q) => q.clientId === clientId);
  if (!item) return undefined;
  forget(item);
  removeBubble(qc, item);
  return item;
}

/** Takes a finished recording: moved to the app's documents and queued. */
export function queueVoice(
  qc: QueryClient,
  uri: string,
  item: Omit<VoiceSend, "file" | "createdAt">,
  onRefused: OnVoiceRefused,
) {
  if (!folder().exists) folder().create({ intermediates: true });
  const file = `${item.clientId}.m4a`;
  // In place before it is queued: `move` is asynchronous since Expo SDK 58, and the flush below read the take before
  // it landed ("FileNotFoundException … voice-outbox/<id>.m4a" on its first try).
  new File(uri).moveSync(new File(folder(), file));
  const full: VoiceSend = { ...item, file, createdAt: new Date().toISOString(), server: placeKey() };
  queue = [...read(), full];
  write();
  showBubble(qc, full);
  void flushVoice(qc, onRefused);
}

/** What was still waiting when the app last closed: its bubbles back in the lists. */
export function restoreVoice(qc: QueryClient, orgId: string) {
  for (const item of read()) if (item.orgId === orgId) showBubble(qc, item);
}
