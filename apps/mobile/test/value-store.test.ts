import { describe, expect, test } from "bun:test";
import { createCacheStore, createValueStore, type FastStore, type SecureStoreLike } from "../src/lib/value-store";

/** MMKV's calls over a map, counting what it is asked. */
function fakeFast() {
  const data = new Map<string, string | boolean>();
  const store: FastStore & { data: typeof data } = {
    data,
    getString: (key) => {
      const value = data.get(key);
      return typeof value === "string" ? value : undefined;
    },
    set: (key, value) => void data.set(key, value),
    remove: (key) => data.delete(key),
    contains: (key) => data.has(key),
  };
  return store;
}

/** SecureStore's calls over a map, counting its reads; `locked` makes every read throw (a phone locked after a restart). */
function fakeSecure(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const state = { reads: 0, locked: false };
  const read = (key: string) => {
    state.reads++;
    if (state.locked) throw new Error("locked");
    return data.get(key) ?? null;
  };
  const secure: SecureStoreLike & { data: typeof data; state: typeof state } = {
    data,
    state,
    getItem: read,
    setItem: (key, value) => void data.set(key, value),
    getItemAsync: async (key) => read(key),
    setItemAsync: async (key, value) => void data.set(key, value),
    deleteItemAsync: async (key) => void data.delete(key),
  };
  return secure;
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const make = (fast: FastStore | null, secure: SecureStoreLike) =>
  createValueStore({ prefix: "app", fast: () => fast, secure, secrets: new Set(["invite"]) });

describe("the phone's remembered values", () => {
  test("a value an earlier version kept in SecureStore moves to the fast store on its first read, once", async () => {
    const fast = fakeFast();
    const secure = fakeSecure({ "app.theme": "dark" });
    const values = make(fast, secure);
    expect(values.readValueSync("theme")).toBe("dark");
    await tick();
    expect(fast.data.get("app.theme")).toBe("dark");
    expect(secure.data.has("app.theme")).toBe(false);
    const reads = secure.state.reads;
    expect(values.readValueSync("theme")).toBe("dark");
    expect(await values.readValue("theme")).toBe("dark");
    expect(secure.state.reads).toBe(reads);
  });

  test("a value that was never kept asks the Keychain once, then never again", () => {
    const secure = fakeSecure();
    const values = make(fakeFast(), secure);
    expect(values.readValueSync("sounds")).toBeNull();
    expect(values.readValueSync("sounds")).toBeNull();
    expect(values.readValueSync("sounds")).toBeNull();
    expect(secure.state.reads).toBe(1);
  });

  test("a Keychain that can't be read yet moves nothing: the value comes over on a later read", () => {
    const secure = fakeSecure({ "app.server": "https://team.example.test" });
    const values = make(fakeFast(), secure);
    secure.state.locked = true;
    expect(values.readValueSync("server")).toBeNull();
    secure.state.locked = false;
    expect(values.readValueSync("server")).toBe("https://team.example.test");
  });

  test("a write lands in the fast store and drops the copy an earlier version left in SecureStore", async () => {
    const fast = fakeFast();
    const secure = fakeSecure({ "app.voice-speed": "1.5" });
    const values = make(fast, secure);
    values.writeValueSync("voice-speed", "2");
    await values.writeValue("home-view", "sectors");
    await tick();
    expect(values.readValueSync("voice-speed")).toBe("2");
    expect(values.readValueSync("home-view")).toBe("sectors");
    expect(secure.data.has("app.voice-speed")).toBe(false);
  });

  test("forgetting a value (a sign-out) leaves it in neither store, moved or not", async () => {
    const fast = fakeFast();
    const secure = fakeSecure({ "app.push-token": "token-1", "app.org": "o1" });
    const values = make(fast, secure);
    expect(values.readValueSync("org")).toBe("o1");
    await values.writeValue("org", null);
    await values.writeValue("push-token", null);
    expect(values.readValueSync("org")).toBeNull();
    expect(values.readValueSync("push-token")).toBeNull();
    expect(secure.data.size).toBe(0);
    expect(fast.data.has("app.org")).toBe(false);
  });

  test("a secret stays in SecureStore and never reaches the fast store", async () => {
    const fast = fakeFast();
    const secure = fakeSecure();
    const values = make(fast, secure);
    await values.writeValue("invite", "invite-token");
    expect(secure.data.get("app.invite")).toBe("invite-token");
    expect(values.readValueSync("invite")).toBe("invite-token");
    expect(await values.readValue("invite")).toBe("invite-token");
    expect([...fast.data.keys()].some((k) => k.includes("invite"))).toBe(false);
    await values.writeValue("invite", null);
    expect(secure.data.has("app.invite")).toBe(false);
  });

  test("without the fast store (a build from before it, the tests), everything stays in SecureStore", async () => {
    const secure = fakeSecure({ "app.theme": "light" });
    const values = make(null, secure);
    expect(values.readValueSync("theme")).toBe("light");
    await values.writeValue("theme", "dark");
    values.writeValueSync("sounds", "off");
    expect(secure.data.get("app.theme")).toBe("dark");
    expect(secure.data.get("app.sounds")).toBe("off");
    await values.writeValue("theme", null);
    expect(secure.data.has("app.theme")).toBe(false);
  });

  test("caches live in their own fast store, or in memory without one", () => {
    const fast = fakeFast();
    const caches = createCacheStore(() => fast);
    expect(caches.readCached("snapshot")).toBeNull();
    caches.writeCached("snapshot", "{}");
    expect(fast.data.get("snapshot")).toBe("{}");
    expect(caches.readCached("snapshot")).toBe("{}");
    caches.writeCached("snapshot", null);
    expect(caches.readCached("snapshot")).toBeNull();

    const inMemory = createCacheStore(() => null);
    inMemory.writeCached("snapshot", "{}");
    expect(inMemory.readCached("snapshot")).toBe("{}");
  });

  test("repeated sync reads hit the in-memory mirror without crossing the fast store again, and writes keep it fresh", async () => {
    const fast = fakeFast();
    let reads = 0;
    const origGet = fast.getString;
    fast.getString = (k) => {
      reads++;
      return origGet(k);
    };
    const values = make(fast, fakeSecure());
    values.writeValueSync("theme", "dark");
    expect(values.readValueSync("theme")).toBe("dark");
    expect(values.readValueSync("theme")).toBe("dark");
    expect(reads).toBe(0);
    await values.writeValue("theme", null);
    expect(values.readValueSync("theme")).toBeNull();
    expect(reads).toBe(0);
    // A key not yet cached reads the fast store once, then serves from memory.
    fast.data.set("app.sounds", "on");
    expect(values.readValueSync("sounds")).toBe("on");
    expect(values.readValueSync("sounds")).toBe("on");
    expect(reads).toBe(1);
  });
});
