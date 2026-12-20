import type { CodeSessionMilestone, CodeSessionNotice, CodeSuggestion, CodeSuggestionStatus } from "./types";

/** A code session's root message (ADR 0215, `meta.codeSession`): which session its thread is. */
export interface CodeSessionRoot {
  sessionId: string;
  repo: string;
  title: string;
  /** Opened from a suggestion in a conversation (§11): there is a way back to it. */
  fromChat: boolean;
  /** The root of one of its other conversations (ADR 0215 §16): their number, from 2. Absent on the main one's. */
  conversation?: number;
}

/** The session a thread's root stands for, if it is a code session's (its conversation shows it, not the root). */
export function codeSessionOf(meta: unknown): CodeSessionRoot | null {
  if (!meta || typeof meta !== "object") return null;
  const c = (meta as { codeSession?: unknown }).codeSession;
  if (!c || typeof c !== "object") return null;
  const { sessionId, repo, title, from, conversation: n } = c as Record<string, unknown>;
  if (typeof sessionId !== "string" || typeof repo !== "string" || typeof title !== "string") return null;
  const conversation = typeof n === "number" && Number.isInteger(n) && n >= 2 ? n : null;
  return {
    sessionId,
    repo,
    title,
    fromChat: Boolean(from && typeof from === "object"),
    ...(conversation ? { conversation } : {}),
  };
}

const MILESTONES: readonly CodeSessionMilestone[] = ["pr_opened", "pr_merged", "closed"];

/**
 * A session's milestone told in the conversation it was opened from (ADR 0215 §19): a notice of kind `code_session`
 * (`meta.notice`), or null.
 */
export function codeSessionNoticeOf(meta: unknown): Omit<CodeSessionNotice, "messageId"> | null {
  if (!meta || typeof meta !== "object") return null;
  const n = (meta as { notice?: unknown }).notice;
  if (!n || typeof n !== "object") return null;
  const { kind, refs } = n as { kind?: unknown; refs?: unknown };
  if (kind !== "code_session" || !refs || typeof refs !== "object") return null;
  const r = refs as Record<string, unknown>;
  const text = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
  const milestone = MILESTONES.find((x) => x === r.milestone);
  if (!milestone || !text("sessionId")) return null;
  return {
    sessionId: text("sessionId"),
    milestone,
    title: text("title"),
    number: text("number") || null,
    url: text("url") || null,
  };
}

/**
 * Of a conversation's messages, the newest milestone notice of each session (ADR 0215 §19): the one shown as the
 * session's card. Older ones stay plain notice lines.
 */
export function newestCodeSessionNotices(
  messages: readonly { id: string; meta?: unknown; createdAt: string }[],
): Set<string> {
  const newest = new Map<string, { id: string; at: number }>();
  for (const m of messages) {
    const notice = codeSessionNoticeOf(m.meta);
    if (!notice) continue;
    const at = Date.parse(m.createdAt) || 0;
    const kept = newest.get(notice.sessionId);
    if (!kept || at >= kept.at) newest.set(notice.sessionId, { id: m.id, at });
  }
  return new Set([...newest.values()].map((n) => n.id));
}

const STATUSES: readonly CodeSuggestionStatus[] = ["pending", "opening", "opened", "here"];

/** The code session an agent's reply suggests (`meta.codeSuggestion`, ADR 0215 §11), or null. */
export function codeSuggestionOf(meta: unknown): CodeSuggestion | null {
  if (!meta || typeof meta !== "object") return null;
  const s = (meta as { codeSuggestion?: unknown }).codeSuggestion;
  if (!s || typeof s !== "object") return null;
  const v = s as Record<string, unknown>;
  const text = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
  const status = STATUSES.find((x) => x === v.status);
  if (!status || !text("id") || !text("agentId") || !text("repo") || !text("askerId")) return null;
  return {
    id: text("id"),
    agentId: text("agentId"),
    repo: text("repo"),
    title: text("title"),
    request: text("request"),
    requestMessageId: text("requestMessageId"),
    askerId: text("askerId"),
    status,
    ...(text("sessionId") ? { sessionId: text("sessionId") } : {}),
    ...(text("by") ? { by: text("by") } : {}),
    ...(text("at") ? { at: text("at") } : {}),
  };
}
