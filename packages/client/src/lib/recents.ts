import type { TFunction } from "i18next";
import type { RecentPlace } from "../api/types";
import { timeAgo } from "./format";
import type { OpenTarget } from "./notifications";

/** Where a place I was opens on the web: a thread, a task, a file, a code session, a DM or a channel. */
export function recentTarget(p: RecentPlace): OpenTarget {
  if (p.kind === "thread" && p.threadId)
    return { to: "/org/$orgId/threads/$threadId", params: { threadId: p.threadId } };
  if (p.kind === "task" && p.issueNumber != null)
    return { to: "/org/$orgId/issues/$number", params: { number: String(p.issueNumber) } };
  if (p.kind === "file" && p.artifactId) return { to: "/org/$orgId/drive/$fileId", params: { fileId: p.artifactId } };
  if (p.kind === "code" && p.codeSessionId)
    return { to: "/org/$orgId/code/$sessionId", params: { sessionId: p.codeSessionId } };
  if (p.kind === "dm" && p.with?.type === "agent")
    return { to: "/org/$orgId/dm/agent/$agentId", params: { agentId: p.with.id } };
  if (p.kind === "dm" && p.with?.type === "person")
    return { to: "/org/$orgId/dm/person/$userId", params: { userId: p.with.id } };
  return { to: "/org/$orgId/c/$channelId", params: { channelId: p.channelId } };
}

/** A place's name: its title, `#channel`, or who a DM is with. */
export function recentName(p: RecentPlace): string {
  if (p.kind === "channel") return `#${p.title ?? ""}`;
  return p.title ?? p.with?.name ?? "";
}

/** What kind of place it is and where it lives: "Thread em #vendas", "Thread com Nina", "Tarefa". */
export function recentWhere(t: TFunction, p: RecentPlace): string {
  if (p.kind !== "thread") return t(`recents.where.${p.kind}`);
  if (p.channelName) return t("recents.where.thread", { channel: p.channelName });
  return p.with ? t("recents.where.threadDm", { name: p.with.name }) : t("recents.where.dm");
}

/** "Você escreveu há 12 min", "Você leu há 2 h". */
export const recentDid = (t: TFunction, p: RecentPlace, now = Date.now()) =>
  t(p.did === "wrote" ? "recents.wrote" : "recents.read", { when: timeAgo(t, p.at, now) });

/**
 * Who a place's face shows: the DM's other one, else whoever else wrote there last. None (the place's kind shows) when
 * the last line is mine or an app's.
 */
export function recentFace(p: RecentPlace): { type: "person" | "agent"; id: string } | null {
  if (p.with) return { type: p.with.type, id: p.with.id };
  const a = p.lastMessage?.author;
  return a && a.type !== "app" && a.id && !p.lastMessage?.mine ? { type: a.type, id: a.id } : null;
}

/**
 * One visit to a place: its conversation, its thread and when I was last there. "Você estava em…" tells a visit once,
 * so going back there later (on any device) is told again.
 */
export const visitKey = (p: Pick<RecentPlace, "channelId" | "threadId" | "at">) =>
  `${p.channelId}:${p.threadId ?? ""}@${p.at}`;

// ponytail: a visit told before the last 20 can be told again; a set with no cap if that ever shows.
const TOLD_MAX = 20;

/**
 * "Você estava em…", once, when the app opens somewhere other than the home: my newest place on any device, unless the
 * app opened on it or this device already told that visit. `told`: the visits this device told, newest first
 * (`toldPlaces`).
 */
export function wereAt(
  places: readonly RecentPlace[] | undefined,
  openedOn: (p: RecentPlace) => boolean,
  told: readonly string[],
): RecentPlace | null {
  const p = places?.[0];
  return p && !openedOn(p) && !told.includes(visitKey(p)) ? p : null;
}

/** The visits a device told (`wereAt`), from its storage, whatever it held. */
export function toldPlaces(raw: string | null): string[] {
  try {
    const list = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

/** The stored list once `p` was told: it first. */
export const withTold = (told: readonly string[], p: RecentPlace) =>
  JSON.stringify([visitKey(p), ...told.filter((k) => k !== visitKey(p))].slice(0, TOLD_MAX));

/** "Você estava em #vendas", "Você estava conversando com Nina", "Você estava em “Preço do plano anual”". */
export function wereAtText(t: TFunction, p: RecentPlace): string {
  const name = recentName(p);
  if (p.kind === "channel") return t("recents.wereAt.channel", { name });
  return t(p.kind === "dm" ? "recents.wereAt.dm" : "recents.wereAt.titled", { name });
}
