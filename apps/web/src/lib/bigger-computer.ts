import { useMemo, useSyncExternalStore } from "react";
import { STORAGE_KEYS, storage } from "@/lib/storage";

/** A wait for room this long before the payer reads that a bigger computer would shorten it. */
export const BIGGER_AFTER_MS = 60_000;
const DAY_MS = 86_400_000;
/** "Not now" hides it this long. */
export const BIGGER_NOT_NOW_MS = 14 * DAY_MS;

/** The last wait the offer showed on (`runId`, when), and until when "Not now" hides it. */
export interface BiggerSeen {
  runId: string;
  at: number;
  hiddenUntil?: number;
}

/** The offer shows on one wait a day: the one it last showed on, or any once a day passed, never while hidden. */
export function biggerOfferShows(seen: BiggerSeen | null, runId: string, now: number) {
  if (!seen) return true;
  if (seen.hiddenUntil !== undefined && now < seen.hiddenUntil) return false;
  return seen.runId === runId || now - seen.at >= DAY_MS;
}

const keyOf = (userId: string, orgId: string) => `${STORAGE_KEYS.biggerSeen}.${userId}.${orgId}`;
const CHANGE_EVENT = "agentes:bigger-seen";

function parseSeen(raw: string | null): BiggerSeen | null {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<BiggerSeen> | null;
    return v && typeof v.runId === "string" && typeof v.at === "number" ? (v as BiggerSeen) : null;
  } catch {
    return null;
  }
}

export const readBiggerSeen = (userId: string, orgId: string) => parseSeen(storage.get(keyOf(userId, orgId)));

export function writeBiggerSeen(userId: string, orgId: string, seen: BiggerSeen) {
  storage.set(keyOf(userId, orgId), JSON.stringify(seen));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function onBiggerSeen(cb: () => void) {
  window.addEventListener(CHANGE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(CHANGE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** One record every waiting turn reads, so the offer shows on one of them and "Not now" hides it on all. */
export function useBiggerSeen(userId: string, orgId: string) {
  const raw = useSyncExternalStore(onBiggerSeen, () => storage.get(keyOf(userId, orgId)));
  return useMemo(() => parseSeen(raw), [raw]);
}
