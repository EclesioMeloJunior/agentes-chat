import { useSyncExternalStore } from "react";
import type { RelayEvent, UserEvent } from "../api/types";

/**
 * A sign-in through the computer (ADR 0299): the vendor sends it back to this computer's address, where the
 * agentes.chat desktop app catches it. Mirror: `RELAY_PORT` in packages/engine/src/connectors/oauth-return.ts.
 */
export const RELAY_PORT = 47823;
const RELAY_PATH = "/api/app/connectors/oauth/callback";
const RELAY_HOSTS = ["127.0.0.1", "localhost"];

/**
 * The address a sign-in through the computer ended on, pasted by the person when no app caught it: its `state`,
 * `code` and `iss`, or the vendor's `error`. Null for anything that isn't this computer's return address. Nothing of
 * it is kept or logged: the code is good for one exchange, by its own person only.
 */
export function parseRelayReturn(
  text: string,
): { state: string; code: string; iss?: string } | { error: string; description?: string } | null {
  const trimmed = text.trim();
  if (!URL.canParse(trimmed)) return null;
  const url = new URL(trimmed);
  if (
    url.protocol !== "http:" ||
    !RELAY_HOSTS.includes(url.hostname) ||
    url.port !== String(RELAY_PORT) ||
    url.pathname !== RELAY_PATH
  ) {
    return null;
  }
  const field = (name: string) => url.searchParams.get(name) ?? undefined;
  const error = field("error");
  if (error) {
    const description = field("error_description");
    return { error: error.slice(0, 100), ...(description ? { description: description.slice(0, 300) } : {}) };
  }
  const state = field("state");
  const code = field("code");
  if (!state || !code || state.length > 200 || code.length > 2000) return null;
  const iss = field("iss");
  return { state, code, ...(iss ? { iss } : {}) };
}

/**
 * agentes.chat on the web at this service's page (`?service=`), or for a server by its address the connect dialog with
 * that address in it (`?address=`), through the computer: what the phone hands to a computer when no desktop app of
 * the person's answered (`server`: agentes.chat's own address).
 */
export function connectOnWebLink(server: string, orgId: string, to: { service?: string; address?: string } = {}) {
  const store = `${server.replace(/\/$/, "")}/org/${encodeURIComponent(orgId)}/connectors`;
  if (to.service) return `${store}?service=${encodeURIComponent(to.service)}`;
  return to.address ? `${store}?address=${encodeURIComponent(to.address)}` : store;
}

/** A desktop app that answered a sign-in through the computer: its computer's name, and whether its port was free. */
export interface RelayDevice {
  device: string;
  deviceId: string;
  busy: boolean;
}

/** How a sign-in through the computer ended (`connector.relay.done`). */
export type RelayDone = Extract<RelayEvent, { type: "connector.relay.done" }>;

const isRelay = (event: UserEvent | RelayEvent): event is RelayEvent => event.type.startsWith("connector.relay.");

/** The relay events this screen heard lately, newest last: the app's own user-event listener feeds them. */
let heard: readonly RelayEvent[] = [];
const listeners = new Set<() => void>();

/**
 * Keeps a relay event the app heard (its realtime connection's user events, whatever screen is open), so a screen that
 * opens once a sign-in started still knows which desktop apps answered: they can answer before the start's own
 * response arrives.
 */
export function hearRelay(event: UserEvent | RelayEvent) {
  if (!isRelay(event) || (event.type !== "connector.relay.ready" && event.type !== "connector.relay.done")) return;
  heard = [...heard.slice(-49), event];
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** What was heard of one sign-in through the computer: the desktop apps that answered (one each), and how it ended. */
export function relayHeard(events: readonly RelayEvent[], pendingId: string | null) {
  const devices: RelayDevice[] = [];
  let done: RelayDone | null = null;
  for (const event of events) {
    if (event.pendingId !== pendingId) continue;
    if (event.type === "connector.relay.ready") {
      const at = devices.findIndex((d) => d.deviceId === event.deviceId);
      if (at >= 0) devices.splice(at, 1);
      devices.push({ device: event.device, deviceId: event.deviceId, busy: event.busy === true });
    }
    if (event.type === "connector.relay.done") done = event;
  }
  return { devices, done };
}

/** `relayHeard` for a screen, kept current as events come (`hearRelay`). */
export function useRelayWatch(pendingId: string | null): { devices: RelayDevice[]; done: RelayDone | null } {
  const events = useSyncExternalStore(
    subscribe,
    () => heard,
    () => heard,
  );
  return relayHeard(events, pendingId);
}
