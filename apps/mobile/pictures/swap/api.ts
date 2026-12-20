import type { ApiClient } from "@agenteschat/client";
import type { QueryClient } from "@tanstack/react-query";
import { busy, current, showing } from "../world";
import { swapped } from "../worlds";

const absent = new Set<string>();

/**
 * A part the made-up workspace lacks reads as absent, as on the web tests' fake (the client checks for some, such as
 * `orgs.boot`), and the log says which were asked for, once per shot.
 */
function lacking(path: string) {
  const id = `${showing.key} ${path}`;
  if (absent.has(id)) return;
  absent.add(id);
  console.log(`[pictures] api-missing ${path}`);
}

const counted = new WeakMap<object, unknown>();

/**
 * Counts every call in flight, at any depth, so the settle probe knows when the screen has its data, and swaps the
 * world's fixed ids for the fake's own on the way in and back (`World.made`). The same part gives the same wrapper
 * every time it is read.
 */
function watched<T extends object>(target: T, path: string): T {
  const known = counted.get(target);
  if (known) return known as T;
  const proxy = new Proxy(target, {
    get(object, key, receiver) {
      const value = Reflect.get(object, key, receiver);
      if (typeof key === "symbol") return value;
      const at = path ? `${path}.${key}` : key;
      if (value === undefined && key !== "then") lacking(at);
      if (typeof value === "function") {
        if (!counted.has(value))
          counted.set(value, (...args: unknown[]) => {
            const { ids } = current();
            const call = () => value.apply(object, swapped(args, ids.in));
            // A URL is made at once; any other call reaches the fake once the world's own part is made.
            const out = ids.known || key.endsWith("Url") ? call() : ids.ready.then(call);
            if (!(out instanceof Promise)) return out;
            busy.calls++;
            return out
              .then((answer) => swapped(answer, ids.out))
              .finally(() => {
                busy.calls--;
                busy.last = performance.now();
              });
          });
        return counted.get(value);
      }
      return value && typeof value === "object" ? watched(value, at) : value;
    },
  });
  counted.set(target, proxy);
  return proxy;
}

let api: ApiClient | null = null;

/** The made-up workspace's server, whatever the place. */
export const createApi = (_place: string): ApiClient => {
  api ??= watched(current().api, "");
  return api;
};

export const startupRequestCount = (): number => 0;

/** Called with the app's query client as it starts: the settle probe keeps it. */
export const refreshCookieOnRefusal = (queryClient: QueryClient): (() => void) => {
  busy.queries = queryClient;
  return () => {};
};

type Real = typeof import("@/lib/api");
type Mine = typeof import("./api");
const _all: Record<Exclude<keyof Real, keyof Mine>, never> = {};
