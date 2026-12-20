import { sessionStore } from "./storage";

const KEY = "agentes.signInLeft";
/** As long as the sign-in's state lives on the server. */
const FRESH_MS = 10 * 60_000;

/** A sign-in this tab left for at a server's own page: its address, its name, and the catalog entry it was. */
export interface SignInLeft {
  serverUrl: string;
  name: string;
  defId?: string;
  /** A package retry must keep the original personal grant, even after a page reload. */
  packageAccess?: { orgId: string; userId: string; agentIds: string[] };
}

/** Kept before leaving: if the person comes back without connecting, it may have refused our return address. */
export function rememberSignIn(left: SignInLeft) {
  sessionStore.set(KEY, JSON.stringify({ ...left, at: Date.now() }));
}

const ended = (search: string) => {
  const back = new URLSearchParams(search);
  return back.has("connected") || back.has("connector_error");
};

/**
 * Called as the page loads, before anything takes the return's words out of the address (`showReturnNotices`): a
 * sign-in the server said ended (connected, or refused with why) offers nothing more.
 */
export function forgetEndedSignIn(search: string) {
  if (ended(search)) sessionStore.remove(KEY);
}

/**
 * The sign-in this tab left for and came back from unfinished, once (taken out as it is read); none once the server
 * said how it ended (`connected`, `connector_error` in the address) or after the state's 10 minutes.
 */
export function takeUnfinishedSignIn(search: string, now = Date.now()): SignInLeft | null {
  const raw = sessionStore.get(KEY);
  sessionStore.remove(KEY);
  if (!raw || ended(search)) return null;
  try {
    const left = JSON.parse(raw) as Partial<SignInLeft> & { at?: number };
    if (typeof left.serverUrl !== "string" || typeof left.name !== "string" || typeof left.at !== "number") return null;
    if (now - left.at > FRESH_MS) return null;
    const access = left.packageAccess;
    if (
      access !== undefined &&
      (!access ||
        !Array.isArray(access.agentIds) ||
        !access.agentIds.length ||
        access.agentIds.length > 20 ||
        !access.agentIds.every((id) => typeof id === "string" && id))
    )
      return null;
    return {
      serverUrl: left.serverUrl,
      name: left.name,
      ...(left.defId ? { defId: left.defId } : {}),
      ...(access ? { packageAccess: access } : {}),
    };
  } catch {
    return null;
  }
}
