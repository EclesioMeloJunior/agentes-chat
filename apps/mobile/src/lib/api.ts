import { type ApiClient, ApiError, createHttpApi } from "@agenteschat/client";
import type { QueryClient } from "@tanstack/react-query";
import { appHeaders, cookieNow, readCookie, refreshCookie } from "./auth";
import { serverOf } from "./server-choice";

/** How long after the JavaScript starts its requests count as the launch's (`startupRequestCount`). */
const STARTUP_MS = 5_000;
const now = () => globalThis.performance?.now() ?? Date.now();
/** Early in the bundle: the app's providers load this module before their first render. */
const loadedAt = now();
let startupRequests = 0;

/** The requests the app started in its first 5 s, for the launch's vitals. */
export const startupRequestCount = (): number => startupRequests;

/**
 * The API client for a place (a server, or one of its accounts: ADR 0183): every request with the session cookie, kept
 * in memory once read (`readCookie`), and `X-Agentes-Client: mobile` (ADR 0035 §3). Screens reach it through `useApi()`.
 */
export const createApi = (place: string): ApiClient =>
  createHttpApi({
    baseUrl: serverOf(place),
    headers: () => {
      if (now() - loadedAt <= STARTUP_MS) startupRequests += 1;
      const cookie = cookieNow(place);
      return cookie === undefined ? readCookie(place).then(appHeaders) : appHeaders(cookie);
    },
  });

/**
 * A request refused for its session (401) reads the place's cookie from SecureStore again: the Expo plugin may hold a
 * newer one than the one in memory. Returns the stop.
 */
export function refreshCookieOnRefusal(queryClient: QueryClient, place: string): () => void {
  const refused = (error: unknown) => error instanceof ApiError && error.status === 401;
  const offQueries = queryClient.getQueryCache().subscribe((event) => {
    if (event.type === "updated" && event.action.type === "error" && refused(event.action.error))
      void refreshCookie(place);
  });
  const offMutations = queryClient.getMutationCache().subscribe((event) => {
    if (event.type === "updated" && event.action.type === "error" && refused(event.action.error))
      void refreshCookie(place);
  });
  return () => {
    offQueries();
    offMutations();
  };
}
