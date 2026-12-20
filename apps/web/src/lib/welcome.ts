import { isNewDay } from "@agenteschat/client/lib/welcome";
import { storage } from "./storage";

export * from "@agenteschat/client/lib/welcome";

/**
 * The channel's sky band: on the first visit of a new day to a workspace, the
 * first channel you open greets you and says what its agents did since your
 * last visit. Visits are kept per workspace in localStorage.
 */
const KEY = "agentes.welcome";

type Visits = Record<string, number>;

function readVisits(): Visits {
  try {
    const raw = JSON.parse(storage.get(KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" ? (raw as Visits) : {};
  } catch {
    return {};
  }
}

/** When I last opened this workspace (ms), or null the first time. */
export function lastVisit(orgId: string): number | null {
  const at = readVisits()[orgId];
  return typeof at === "number" && Number.isFinite(at) ? at : null;
}

export function markVisit(orgId: string, now = Date.now()) {
  storage.set(KEY, JSON.stringify({ ...readVisits(), [orgId]: now }));
}

/** A workspace's greeting on this page load: when I was here last, whether it greets, the channel that took it. */
export type Greeting = { last: number | null; show: boolean; channelId?: string; closed?: boolean };

const greetings = new Map<string, Greeting>();

/**
 * One greeting per workspace per page load: the first channel opened on a new day claims it (never on the very first
 * visit: onboarding greets then). Asking for it marks this visit.
 */
export function claimGreeting(orgId: string, channelId: string): Greeting {
  let g = greetings.get(orgId);
  if (!g) {
    const last = lastVisit(orgId);
    g = { last, show: isNewDay(last) };
    greetings.set(orgId, g);
    markVisit(orgId);
  }
  if (g.show && !g.channelId) g.channelId = channelId;
  return g;
}

/** Forgets this page load's greetings, as a new page load does (tests and the catalog's stories). */
export function forgetGreetings() {
  greetings.clear();
}
