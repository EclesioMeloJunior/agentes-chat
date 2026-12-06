import {
  type BrowserHandoff,
  browserCardAt,
  browserShownAt,
  type LiveRun,
  type Message,
  type TalkKind,
} from "@agenteschat/client";
import type { ConversationWait } from "@agenteschat/client/lib/computer-queue";
import { issueTakenOf } from "@agenteschat/client/lib/issues";
import { messageMediaOf } from "@agenteschat/client/lib/media";
import { isEventLine } from "@agenteschat/client/lib/notices";
import { voiceOf } from "@agenteschat/client/lib/voice";
import type { ChatRow } from "../logic";

export type Row =
  | (ChatRow & {
      /** A quiet line right under another: they stack as one group. */
      afterLine?: boolean;
      /** The next row of a turn under anything but a row of it: it takes a turn's gap. */
      newTurn?: boolean;
    })
  | { kind: "marker"; key: string; text: string }
  /** A file's conversation (ADR 0199, 0208): where the file was made or sent from, at its top. */
  | { kind: "origin"; key: string; artifactId: string; fileKind: TalkKind }
  /** A code session's conversation (ADR 0215 §11): where a suggestion opened it from, at its top. */
  | { kind: "codeOrigin"; key: string; sessionId: string }
  /** A run in line for its computer (`conversationWaits`): no live row of its own, this one for all its messages. */
  | { kind: "wait"; key: string; wait: ConversationWait }
  /** An agent's browser card: its live run in the browser, or (no run row) a take over held here. */
  | { kind: "browser"; key: string; run: LiveRun; handoff?: undefined }
  | { kind: "browser"; key: string; run: null; handoff: BrowserHandoff }
  /** Where the picture an agent is making will show (`makingImage`), until its reply takes its place. */
  | { kind: "image"; key: string; run: LiveRun }
  | { kind: "unseen"; key: string };

export const rowKey = (r: Row) => r.key;

/**
 * The messages' rows, then the live ones, except an agent's browser card: it stays where it showed (`browserCardAt`),
 * so what people send while the agent browses reads under it.
 */
export function withLiveRows(messageRows: Row[], liveRows: Row[]): Row[] {
  if (liveRows.length === 0) return messageRows;
  const messageOf = (r: Row) => (r.kind === "message" ? r.message : null);
  const out = [...messageRows];
  const end: Row[] = [];
  const placed: { at: number; i: number; row: Row }[] = [];
  for (const [i, row] of liveRows.entries()) {
    const at =
      row.kind === "browser" && row.run
        ? browserCardAt(
            messageRows,
            { shownAt: browserShownAt(row.run.work), triggerMessageId: row.run.triggerMessageId },
            messageOf,
          )
        : messageRows.length;
    if (at < messageRows.length) placed.push({ at, i, row });
    else end.push(row);
  }
  // From the last place up, so the places above stay where they were.
  for (const { at, row } of placed.sort((a, b) => b.at - a.at || b.i - a.i)) out.splice(at, 0, row);
  if (placed.length === 0) return [...out, ...end];
  // A card between two rows of one author's run ends it: the row under it shows its face and name again.
  const split = out.map((r, i): Row => {
    if (r.kind !== "message") return r;
    if (r.grouped && out[i - 1]?.kind === "browser") return { ...r, grouped: false, above: undefined };
    if (r.continued && out[i + 1]?.kind === "browser") return { ...r, continued: false };
    return r;
  });
  return [...split, ...end];
}
export const isQuietLine = (r: Row | undefined) =>
  r?.kind === "message" &&
  (r.standIn !== undefined || isEventLine(r.message.meta) || issueTakenOf(r.message.meta) !== null);
/**
 * A row's type for the list, which keeps sizes per type: messages by how long they are and whether they carry a card,
 * so a row not measured yet is guessed close to its size and older pages land without a jump. Worked out once per
 * message (`messageType`): the list asks again for every row whose size it hasn't measured, on each of its passes.
 */
export const rowType = (r: Row) => {
  if (r.kind !== "message") return r.kind;
  if (r.standIn) return "consult-line";
  const kept = typesKept.get(r.message);
  if (kept !== undefined) return kept;
  const type = messageType(r.message);
  typesKept.set(r.message, type);
  return type;
};

/** Each message's type (`rowType`), kept with the message itself: a message changed is another object. */
const typesKept = new WeakMap<Message, string>();

function messageType(m: Message): string {
  // A GIF or a sticker alone (ADR 0091) is about its picture's size, not a text's.
  if (voiceOf(m.meta)) return "message-voice";
  // Words that are only blank are none (as a trimmed copy would say, without making one).
  const media = /\S/.test(m.body) ? null : messageMediaOf(m.meta);
  if (media) return `message-${media.kind}`;
  const n = m.body.length;
  const size = n < 80 ? "s" : n < 320 ? "m" : n < 1200 ? "l" : "xl";
  return m.meta && Object.keys(m.meta).length > 0 ? `message-${size}-card` : `message-${size}`;
}
/** A sticker's row counts as in view from here: one barely in at the edge doesn't take a place among those playing. */
export const STICKER_VIEW = { id: "stickers", itemVisiblePercentThreshold: 30 };
export const DIVIDER_KEY = "unseen-divider";

/** A message's row in the conversation's list. */
export type MessageItem = Extract<Row, { kind: "message" }>;
