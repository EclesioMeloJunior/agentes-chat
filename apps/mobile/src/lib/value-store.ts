/**
 * The logic of the phone's remembered values (`storage.ts`), apart from the native modules it runs on, so it can be
 * tested: a fast key-value store (MMKV) for what isn't a secret, SecureStore for what is, and the one move of a value
 * an earlier version kept in SecureStore.
 */

/** What the fast store gives (MMKV's own calls). */
export interface FastStore {
  getString(key: string): string | undefined;
  set(key: string, value: string | boolean): void;
  remove(key: string): boolean;
  contains(key: string): boolean;
}

/** What SecureStore gives (expo-secure-store's own calls). */
export interface SecureStoreLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface ValueStoreOptions {
  /** Every name is kept under `<prefix>.<name>`, in both stores. */
  prefix: string;
  /** The fast store, opened on first use; null without it (the values then stay in SecureStore, as they always were). */
  fast: () => FastStore | null;
  secure: SecureStoreLike;
  /** The names kept in SecureStore all the same. */
  secrets: ReadonlySet<string>;
}

export function createValueStore({ prefix, fast, secure, secrets }: ValueStoreOptions) {
  const key = (name: string) => `${prefix}.${name}`;
  /** Where the fast store marks a name as moved out of SecureStore (read there once, deleted there). */
  const movedKey = (name: string) => `${prefix}~moved.${name}`;
  /** In-memory mirror for non-secret keys backed by the fast store so repeated sync reads never cross the bridge. */
  const cache = new Map<string, string | null>();

  const secureGet = (name: string): string | null => {
    try {
      return secure.getItem(key(name));
    } catch {
      return null;
    }
  };

  /**
   * The first look at `name` in the fast store: what an earlier version kept in SecureStore comes over, once. A read
   * that fails (a phone still locked after a restart) moves nothing and is tried again next time; one that finds nothing
   * marks the name, so no later read asks the Keychain again.
   */
  const moveOnce = (store: FastStore, name: string): string | null => {
    const marker = movedKey(name);
    if (store.contains(marker)) return null;
    let old: string | null;
    try {
      old = secure.getItem(key(name));
    } catch {
      return null;
    }
    if (old !== null) store.set(key(name), old);
    store.set(marker, true);
    if (old !== null) secure.deleteItemAsync(key(name)).catch(() => {});
    return old;
  };

  /** A value written to the fast store: a copy an earlier version left in SecureStore goes, the first time. */
  const settle = (store: FastStore, name: string) => {
    const marker = movedKey(name);
    if (store.contains(marker)) return;
    store.set(marker, true);
    secure.deleteItemAsync(key(name)).catch(() => {});
  };

  /** The value under `name`, read synchronously; null when missing or unreadable. */
  function readValueSync(name: string): string | null {
    const store = fast();
    if (!store || secrets.has(name)) return secureGet(name);
    if (cache.has(name)) return cache.get(name) ?? null;
    try {
      const hit = store.getString(key(name));
      if (hit !== undefined) {
        cache.set(name, hit);
        return hit;
      }
      const moved = moveOnce(store, name);
      if (moved !== null || store.contains(movedKey(name))) cache.set(name, moved);
      return moved;
    } catch {
      return null;
    }
  }

  /** `readValueSync`, for callers that wait (a secret is read without blocking the thread). */
  async function readValue(name: string): Promise<string | null> {
    if (fast() && !secrets.has(name)) return readValueSync(name);
    try {
      return await secure.getItemAsync(key(name));
    } catch {
      return null;
    }
  }

  /** `writeValue` at once, for a value read back in the same render (`readValueSync`). */
  function writeValueSync(name: string, value: string): void {
    const store = fast();
    try {
      if (!store || secrets.has(name)) secure.setItem(key(name), value);
      else {
        store.set(key(name), value);
        cache.set(name, value);
        settle(store, name);
      }
    } catch {
      // Storage unavailable: the app works without remembering.
    }
  }

  /** Keeps `value` under `name`, or forgets it (null); never throws. */
  async function writeValue(name: string, value: string | null): Promise<void> {
    const store = fast();
    try {
      if (!store || secrets.has(name)) {
        if (value === null) await secure.deleteItemAsync(key(name));
        else await secure.setItemAsync(key(name), value);
        return;
      }
      if (value !== null) {
        store.set(key(name), value);
        cache.set(name, value);
        settle(store, name);
        return;
      }
      store.remove(key(name));
      cache.set(name, null);
      // Gone from SecureStore too when it never moved: a sign-out leaves nothing of it anywhere.
      if (!store.contains(movedKey(name))) {
        store.set(movedKey(name), true);
        await secure.deleteItemAsync(key(name));
      }
    } catch {
      // Storage unavailable: the app works without remembering.
    }
  }

  return { readValueSync, readValue, writeValueSync, writeValue };
}

/**
 * Large values the app keeps to start faster (the conversations' snapshot): in their own fast store, never in
 * SecureStore; in memory where there is no fast store, as a cache the app can always do without.
 */
export function createCacheStore(open: () => FastStore | null) {
  let store: FastStore | null | undefined;
  const inMemory = new Map<string, string>();
  const opened = () => {
    if (store === undefined) store = open();
    return store;
  };
  return {
    /** The value, read synchronously; null when there is none. */
    readCached(name: string): string | null {
      const fast = opened();
      try {
        return (fast ? fast.getString(name) : inMemory.get(name)) ?? null;
      } catch {
        return null;
      }
    },
    /** Keeps a value, or drops it (null); never throws. */
    writeCached(name: string, value: string | null): void {
      const fast = opened();
      try {
        if (!fast) {
          if (value === null) inMemory.delete(name);
          else inMemory.set(name, value);
        } else if (value === null) fast.remove(name);
        else fast.set(name, value);
      } catch {
        // Not kept: the next launch loads from the server.
      }
    },
  };
}
