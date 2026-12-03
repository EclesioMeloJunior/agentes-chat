/**
 * Each place's session cookie in memory (`auth.ts`), apart from Better Auth so it can be tested: read from storage
 * once, then kept, so a request never waits on the Keychain. `refresh` reads it again (a new session stored, a request
 * refused); `forget` empties it as a sign-out starts.
 */
export function createCookieCache(read: (place: string) => Promise<string>) {
  const cookies = new Map<string, string>();
  /** The read on its way per place, which every caller joins. */
  const reading = new Map<string, Promise<string>>();
  /** Bumped by every read and every sign-out: a read that a newer one overtook keeps nothing. */
  const generations = new Map<string, number>();
  /** Told whenever a kept cookie changes (read, refreshed, forgotten): what draws with it draws again. */
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const nextGeneration = (place: string) => {
    const generation = (generations.get(place) ?? 0) + 1;
    generations.set(place, generation);
    return generation;
  };

  /** Reads a place's cookie from storage again and keeps it. */
  function refresh(place: string): Promise<string> {
    const generation = nextGeneration(place);
    const pending = Promise.resolve()
      .then(() => read(place))
      .catch(() => "")
      .then((cookie): string | Promise<string> => {
        if (generations.get(place) === generation) {
          const before = cookies.get(place);
          cookies.set(place, cookie);
          reading.delete(place);
          if (before !== cookie) changed();
          return cookie;
        }
        // A newer read, or a sign-out, overtook this one: its answer instead.
        return reading.get(place) ?? cookies.get(place) ?? "";
      });
    reading.set(place, pending);
    return pending;
  }

  return {
    refresh,
    /** A sign-out started: no request sends the session again, and a read on its way keeps nothing. */
    forget(place: string) {
      nextGeneration(place);
      reading.delete(place);
      const before = cookies.get(place);
      cookies.set(place, "");
      if (before !== "") changed();
    },
    /** From memory once read, else the read on its way (or a new one). */
    get(place: string): Promise<string> {
      const known = cookies.get(place);
      if (known !== undefined) return Promise.resolve(known);
      return reading.get(place) ?? refresh(place);
    },
    /** The cookie kept for a place, or undefined before its first read. */
    now: (place: string): string | undefined => cookies.get(place),
    /** Listens to changes of any kept cookie; returns the stop. */
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
