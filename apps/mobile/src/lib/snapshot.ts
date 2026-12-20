import { readSnapshot, type SavedSnapshot, type SnapshotController, type SnapshotStorage } from "@agenteschat/client";
import { File, Paths } from "expo-file-system";
import { afterLaunch } from "./after-launch";
import { perServer, placeKey, signedInServers } from "./server";
import { readCached, writeCached } from "./storage";

/**
 * A place's conversations snapshot (`createSnapshot`), one per server and account (ADR 0154, ADR 0183), in the app's
 * cache store (`readCached`): read synchronously, so the launch puts it in the cache before the first frame and the
 * home draws from it. Never throws: a failure just means no snapshot. In the caches' directory: not backed up, and the
 * system may clear it (the app then loads from the server).
 */
const nameFor = (place: string) => perServer("chats-snapshot", place);
const chatNameFor = (place: string, chat: string) => perServer(`chat-snap:${chat}`, place);

/** Active place's snapshot controller: lets tap/open paths hydrate a tier-2 chat synchronously before a push. */
let activeSnapshot: SnapshotController | null = null;

/** Binds the active place's snapshot controller (called when `AppProviders` sets up its place scope). */
export function setActiveSnapshot(snapshot: SnapshotController | null): void {
  activeSnapshot = snapshot;
}

/**
 * Synchronously hydrates one chat's tier-2 snapshot (messages, threads, consultations, roster, cards) into the active
 * QueryClient in <1 ms. No-op when already hydrated, absent, or loaded from the server.
 */
export function hydrateSavedChat(orgId: string | null | undefined, channelId: string | null | undefined): boolean {
  if (!orgId || !channelId || !activeSnapshot) return false;
  return activeSnapshot.hydrateChat(orgId, channelId);
}

/** Chat keys (`<orgId>/<channelId>`) persisted in tier-2 storage for the active place, most recent first. */
export function storedSnapshotChats(): string[] {
  return activeSnapshot ? activeSnapshot.storedChats() : [];
}

/** Where earlier versions kept it: a file in the cache folder. */
const oldFile = (place: string) => new File(Paths.cache, `${nameFor(place)}.json`);

function dropOldFile(place: string) {
  try {
    const file = oldFile(place);
    if (file.exists) file.delete();
  } catch {
    // The system clears its caches anyway.
  }
}

/** Set once an earlier version's files were looked for (`fromOldFile`). */
const FILES_MOVED = "chats-snapshot-files-moved";

/**
 * The snapshot an earlier version left in a file, moved into the cache store once, so the first launch after the update
 * draws from it too. The other places' files go once the app is in view.
 */
function fromOldFile(place: string): string | null {
  if (readCached(FILES_MOVED)) return null;
  writeCached(FILES_MOVED, "1");
  let raw: string | null = null;
  try {
    const file = oldFile(place);
    if (file.exists) {
      raw = file.textSync();
      file.delete();
    }
  } catch {
    raw = null;
  }
  if (raw) writeCached(nameFor(place), raw);
  afterLaunch(() => {
    for (const other of signedInServers()) if (other !== place) dropOldFile(other);
  });
  return raw;
}

const now = () => globalThis.performance?.now() ?? Date.now();

/** What the launch found: whether a usable snapshot was there, its size in characters (about its bytes), its read. */
export interface SnapshotStats {
  hit: boolean;
  bytes: number;
  parseMs: number;
}

/** A place's snapshot, read and checked; one that can't be used (unreadable, too old, another version) goes. */
function readFor(place: string, raw: string | null): SavedSnapshot | null {
  const saved = readSnapshot(raw);
  if (raw && !saved) writeCached(nameFor(place), null);
  return saved;
}

/** The snapshot of the place the app opens on, read as this module loads: before the app's first render. */
const boot = (() => {
  const place = placeKey();
  const started = now();
  let raw: string | null = null;
  let saved: SavedSnapshot | null = null;
  try {
    raw = readCached(nameFor(place)) ?? fromOldFile(place);
    saved = readFor(place, raw);
  } catch {
    saved = null;
  }
  const stats: SnapshotStats = { hit: saved !== null, bytes: raw?.length ?? 0, parseMs: now() - started };
  return { place, saved, taken: false, stats };
})();

/**
 * The saved snapshot of `place`, ready to restore (`restoreSaved`), or null. At launch, the one read before the first
 * render; for another place (a switch of server or account), read now.
 */
export function savedSnapshotFor(place: string): SavedSnapshot | null {
  if (!boot.taken && place === boot.place) {
    boot.taken = true;
    const saved = boot.saved;
    // The cache holds it from here.
    boot.saved = null;
    return saved;
  }
  return readFor(place, readCached(nameFor(place)));
}

/** The launch's snapshot read, for the vitals. */
export const snapshotStats = (): SnapshotStats => ({ ...boot.stats });

/**
 * A place's snapshot store for `createSnapshot`: lightweight shell key for cold start + per-chat tier-2 keys so
 * opening any recent conversation hydrates synchronously on demand without paying JSON.parse on launch.
 */
export const snapshotStoreFor = (server: string): SnapshotStorage => ({
  readNow: () => readCached(nameFor(server)),
  read: async () => readCached(nameFor(server)),
  write: async (value) => writeCached(nameFor(server), value),
  remove: async () => {
    writeCached(nameFor(server), null);
    dropOldFile(server);
  },
  chats: {
    readNow: (chat) => readCached(chatNameFor(server, chat)),
    write: async (chat, value) => writeCached(chatNameFor(server, chat), value),
    remove: async (chat) => writeCached(chatNameFor(server, chat), null),
  },
});
