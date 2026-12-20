import { sseData } from "@agenteschat/providers/sse";
import type { FetchLike } from "../api/http";
import type { SocketLike } from "../realtime/connection";
import type { RecorderSession } from "./types";

/**
 * The hidden recording view's one way to the server: `/api/recorder/v1/*` with the recorder's own token, never a
 * cookie, and nothing else. Every other request the app's code might make there is refused here, before the network.
 */
export const RECORDER_API = "/api/recorder/v1/";

/** `window.__agentesRecorder`: the token the recorder put there before the page loaded, and what the page tells it. */
export interface RecorderHandle {
  token: string;
  /** Media is connected and the first members are drawn: capture may start. */
  ready?: boolean;
  /** The call ended or the recording was stopped: capture may stop. */
  ended?: boolean;
}

export interface RecorderClient {
  session(): Promise<RecorderSession>;
  /** Signaling for an `sfu` join, the same body and answer as a person's `…/calls/{callId}/media`. */
  media<R>(request: object): Promise<R>;
  /**
   * The call's events while recording: each server-sent event's data is the same JSON a person in the call gets
   * (`call.updated`, `call.media`, `call.room`), or `recorder.stop`. Reconnects until `signal` aborts.
   */
  events(listener: (event: { type: string }) => void, signal: AbortSignal): Promise<void>;
  /** A `fetch` for the app's own API client: the recorder's routes with its token, everything else refused. */
  fetch: FetchLike;
  /** The socket of an agent's computer the call shows (`/api/desktop`, watch only), opened with the token. */
  socket(url: string): SocketLike;
}

export const RECORDER_STOP = "recorder.stop";
/** The desktop socket's subprotocol for the recording view; the token is the second. */
export const RECORDER_SOCKET_PROTOCOL = "agentes.recorder";
/** An agent's desktop state as the app asks it, answered by the recorder's own route. */
const DESKTOP_STATUS = /^\/api\/app\/organizations\/[^/]+\/agents\/([^/]+)\/desktop$/;
/** How long the events wait before connecting again after a drop (ms). */
export const RECORDER_EVENTS_RETRY_MS = 2000;

export class RecorderRefused extends Error {
  constructor(readonly path: string) {
    super(`not a recorder route: ${path}`);
  }
}

const pathOf = (input: string) => {
  try {
    return new URL(input, "http://recorder.invalid").pathname;
  } catch {
    return input;
  }
};

export function createRecorderClient(
  token: string,
  send: FetchLike = (input, init) => fetch(input, init),
): RecorderClient {
  const guarded: FetchLike = (asked, init) => {
    const desktop = DESKTOP_STATUS.exec(pathOf(asked))?.[1];
    const input = desktop ? `${RECORDER_API}desktop/${desktop}` : asked;
    if (!pathOf(input).startsWith(RECORDER_API)) return Promise.reject(new RecorderRefused(input));
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${token}`);
    return send(input, { ...init, headers, credentials: "omit" });
  };
  const json = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await guarded(`${RECORDER_API}${path}`, init);
    if (!res.ok) throw new Error(`recorder ${path}: ${res.status}`);
    return (await res.json()) as T;
  };
  return {
    fetch: guarded,
    socket(url) {
      if (pathOf(url) !== "/api/desktop") throw new RecorderRefused(url);
      return new WebSocket(url, [RECORDER_SOCKET_PROTOCOL, token]) as unknown as SocketLike;
    },
    session: () => json<RecorderSession>("session"),
    media: <R>(request: object) =>
      json<R>("media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request),
      }),
    async events(listener, signal) {
      while (!signal.aborted) {
        try {
          const res = await guarded(`${RECORDER_API}events`, { signal, headers: { accept: "text/event-stream" } });
          if (!res.ok || !res.body) throw new Error(`recorder events: ${res.status}`);
          for await (const data of sseData(res.body)) {
            try {
              const event = JSON.parse(data) as { type?: unknown };
              if (event && typeof event.type === "string") listener(event as { type: string });
            } catch {
              // A line this build can't read: the next one still counts.
            }
          }
        } catch {
          if (signal.aborted) return;
        }
        if (signal.aborted) return;
        await new Promise((ok) => setTimeout(ok, RECORDER_EVENTS_RETRY_MS));
      }
    },
  };
}
