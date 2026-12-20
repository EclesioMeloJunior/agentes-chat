import {
  BROWSER_DEVICE_PATH,
  type BrowserAnswer,
  type BrowserOffer,
  type PairedBrowser,
} from "@agenteschat/adapters/browser-device";
import { type Credential, Problem, type Profile } from "./protocol";

async function request<T>(
  server: string,
  path: string,
  token?: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(path === "poll" ? 26_000 : 15_000);
  const combined = new AbortController();
  const stop = () => combined.abort();
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop);
  timeout.addEventListener("abort", stop);
  try {
    const response = await fetch(`${server}${BROWSER_DEVICE_PATH}/${path}`, {
      method: path === "disconnect" ? "DELETE" : body === undefined ? "GET" : "POST",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: combined.signal,
    });
    if (response.status === 401) throw new Problem(token ? "revoked" : "invalid");
    if (response.status === 429) throw new Problem("slow");
    if (response.status === 409) throw new Problem("expired");
    if (response.status === 403) throw new Problem("access");
    if (!response.ok) throw new Problem("offline");
    return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  } finally {
    signal?.removeEventListener("abort", stop);
    timeout.removeEventListener("abort", stop);
  }
}

export async function exchange(server: string, code: string, name: string) {
  const result = await request<{ token: string; browser: PairedBrowser }>(server, "pair", undefined, { code, name });
  if (!/^acbd_[A-Za-z0-9_-]{43}$/.test(result.token) || !result.browser?.id) throw new Problem("invalid");
  return result;
}

export function deviceApi({ server, token }: Credential, signal: AbortSignal) {
  const call = <T>(path: string, body?: unknown) => request<T>(server, path, token, body, signal);
  return {
    status: () => call<Profile>("status"),
    poll: () => call<{ offer: BrowserOffer | null }>("poll", {}),
    begin: (id: string) => call<{ domains: string[] | null }>("begin", { id }),
    answer: (id: string, answer: BrowserAnswer) => call<void>("answer", { id, answer }),
    pause: (paused: boolean) => call<void>("pause", { paused }),
    disconnect: () => request<void>(server, "disconnect", token),
  };
}
