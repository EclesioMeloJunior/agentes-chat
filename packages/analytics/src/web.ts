import { cleanReferrer, newTrackerId, type TrackerSend, type UtmParams, utmParamsOf, utmQuery } from "./protocol";
import { createTracker, type Tracker, type TrackerHome } from "./tracker";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

type Listener = () => void;

interface Listens {
  addEventListener(type: string, listener: Listener, options?: { capture?: boolean; passive?: boolean }): void;
  removeEventListener(type: string, listener: Listener, options?: { capture?: boolean }): void;
}

/** The browser as the tracker uses it: the page's own `window` unless a test gives one. */
export interface WebHost extends Listens {
  location: { hostname: string; search: string; protocol: string };
  document: Listens & { cookie: string; referrer: string; visibilityState: string };
  screen: { width: number; height: number };
  navigator?: { doNotTrack?: string | null; globalPrivacyControl?: boolean };
  localStorage?: StorageLike;
  sessionStorage?: StorageLike;
  self?: unknown;
  top?: unknown;
}

export interface WebTrackerOptions {
  /** Posts a call to the app's own server (`api.analytics.send`). */
  send: TrackerSend;
  /**
   * The names' prefix: cookies `<prefix>vid` (visitor), `<prefix>sid`/`<prefix>sts` (session and its last moment),
   * `<prefix>ref` (where the visit came from) and `<prefix>utm` (its campaign), and the same in the browser's storage.
   */
  prefix: string;
  /**
   * The parent domain the cookies go on (`.example.com`): a website on that domain with the same tracker and prefix
   * shares its visitor, session, referrer and campaign with the app. Null, or a domain this site isn't under: the
   * browser's storage, for this site alone.
   */
  cookieDomain?: string | null;
  sessionTimeoutMs?: number;
  host?: WebHost;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

const YEAR_S = 365 * 24 * 3600;

const cookieNames = (p: string) => ({
  vid: `${p}vid`,
  sid: `${p}sid`,
  sts: `${p}sts`,
  ref: `${p}ref`,
  utm: `${p}utm`,
});
const storageKeys = (p: string) => ({
  visitor: `${p}visitor_id`,
  session: `${p}session_id`,
  sessionAt: `${p}session_timestamp`,
  referrer: `${p}original_referrer`,
});

/** `cookieDomain` when this site is under it, else null: the browser would refuse its cookies. */
function domainHere(host: WebHost, cookieDomain: string | null | undefined): string | null {
  const root = cookieDomain?.replace(/^\./, "").toLowerCase();
  const here = host.location.hostname.toLowerCase();
  return root && (here === root || here.endsWith(`.${root}`)) ? (cookieDomain as string) : null;
}

/**
 * Takes the visitor, the session and where the visit came from off this browser, the cookies shared with a website
 * included: whatever comes next, there or here, is a new visitor's.
 */
export function forgetWebVisitor(options: Pick<WebTrackerOptions, "prefix" | "cookieDomain" | "host">) {
  const host = options.host ?? (globalThis as unknown as WebHost);
  const domain = domainHere(host, options.cookieDomain);
  const keys = storageKeys(options.prefix);
  const tries: (() => void)[] = [
    () => host.localStorage?.removeItem(keys.visitor),
    ...[keys.session, keys.sessionAt, keys.referrer].map((key) => () => host.sessionStorage?.removeItem(key)),
  ];
  if (domain) {
    for (const name of Object.values(cookieNames(options.prefix))) {
      tries.push(() => {
        host.document.cookie = `${name}=; path=/; SameSite=Lax; domain=${domain}; max-age=0`;
      });
    }
  }
  for (const attempt of tries) {
    try {
      attempt();
    } catch {
      // Storage or cookies turned off: nothing is kept there.
    }
  }
}

/** A campaign as the cookie keeps it, in short keys (what a website's tracker on the same domain writes too). */
interface StoredUtm {
  s?: string;
  m?: string;
  c?: string;
  t?: string;
  n?: string;
}

const toStored = (u: UtmParams): StoredUtm => ({
  s: u.utm_source,
  m: u.utm_medium,
  c: u.utm_campaign,
  t: u.utm_term,
  n: u.utm_content,
});

const fromStored = (u: StoredUtm): UtmParams | null => {
  const params: UtmParams = {};
  const pairs = [
    ["utm_source", u.s],
    ["utm_medium", u.m],
    ["utm_campaign", u.c],
    ["utm_term", u.t],
    ["utm_content", u.n],
  ] as const;
  for (const [key, value] of pairs) if (typeof value === "string" && value) params[key] = value.slice(0, 200);
  return Object.keys(params).length > 0 ? params : null;
};

/**
 * The web app's tracker (ADR 0274): `createTracker` in a browser tab. The visitor lives a year and the session until
 * half an hour without anything, in cookies on `cookieDomain` (shared with a website there) or in the browser's storage;
 * the referrer and the campaign are the visit's first, kept for its session. A hidden tab sends the view's duration,
 * and a click counts on the view. Null in a frame (the page around it tracks itself) and in a browser that says Do Not
 * Track or Global Privacy Control.
 */
export function createWebTracker(options: WebTrackerOptions): Tracker | null {
  const host = options.host ?? (globalThis as unknown as WebHost);
  try {
    if (host.self !== host.top) return null;
  } catch {
    // A sandboxed frame can't read its top.
    return null;
  }
  if (host.navigator?.doNotTrack === "1" || host.navigator?.globalPrivacyControl) return null;
  const domain = domainHere(host, options.cookieDomain);
  const now = options.now ?? Date.now;
  const names = cookieNames(options.prefix);
  const keys = storageKeys(options.prefix);

  // Storage can throw (a private window, storage turned off): a read is then nothing, a write is lost.
  const read = (storage: StorageLike | undefined, key: string) => {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const write = (storage: StorageLike | undefined, key: string, value: string | null) => {
    try {
      if (value === null) storage?.removeItem(key);
      else storage?.setItem(key, value);
    } catch {
      // As above.
    }
  };
  const local = () => host.localStorage;
  const tab = () => host.sessionStorage;

  const getCookie = (name: string) => {
    try {
      const match = host.document.cookie.match(
        new RegExp(`(?:^|; )${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=([^;]*)`),
      );
      return match?.[1] !== undefined ? decodeURIComponent(match[1]) : null;
    } catch {
      return null;
    }
  };
  /** `maxAge` in seconds; null: for the browser's session. */
  const setCookie = (name: string, value: string, maxAge: number | null) => {
    if (!domain) return;
    let cookie = `${name}=${encodeURIComponent(value)}; path=/; SameSite=Lax; domain=${domain}`;
    if (maxAge !== null) cookie += `; max-age=${maxAge}`;
    if (host.location.protocol === "https:") cookie += "; Secure";
    try {
      host.document.cookie = cookie;
    } catch {
      // Cookies turned off.
    }
  };
  const clearAttribution = () => {
    setCookie(names.ref, "", 0);
    setCookie(names.utm, "", 0);
  };

  /** Where the visit came from, from outside this site (and the website's, under the same domain); "" for nowhere. */
  const originalReferrer = (): string => {
    if (domain) {
      const kept = getCookie(names.ref);
      if (kept !== null) return cleanReferrer(kept);
    } else {
      const kept = read(tab(), keys.referrer);
      if (kept !== null) return kept;
    }
    let outside = "";
    try {
      const said = host.document.referrer;
      if (said) {
        const from = new URL(said).hostname;
        const root = domain?.replace(/^\./, "") ?? null;
        const ours = from === host.location.hostname || (root !== null && (from === root || from.endsWith(`.${root}`)));
        if (!ours) outside = cleanReferrer(said);
      }
    } catch {
      // Not an address.
    }
    if (domain) setCookie(names.ref, outside, null);
    else write(tab(), keys.referrer, outside);
    return outside;
  };

  /** The visit's campaign: the address's, kept for the session, else the one kept. */
  const campaign = (): UtmParams | null => {
    const fromAddress = utmParamsOf(host.location.search);
    if (fromAddress) {
      setCookie(names.utm, JSON.stringify(toStored(fromAddress)), null);
      return fromAddress;
    }
    if (!domain) return null;
    const kept = getCookie(names.utm);
    if (!kept) return null;
    try {
      const parsed: unknown = JSON.parse(kept);
      return parsed && typeof parsed === "object" ? fromStored(parsed as StoredUtm) : null;
    } catch {
      return null;
    }
  };

  const home: TrackerHome = {
    send: options.send,
    visitor() {
      if (domain) {
        let id = getCookie(names.vid);
        if (!id) {
          id = read(local(), keys.visitor) ?? newTrackerId();
          setCookie(names.vid, id, YEAR_S);
        }
        return id;
      }
      let id = read(local(), keys.visitor);
      if (!id) {
        id = newTrackerId();
        write(local(), keys.visitor, id);
      }
      return id;
    },
    setVisitor(id) {
      if (domain) setCookie(names.vid, id, YEAR_S);
      else write(local(), keys.visitor, id);
    },
    session(timeoutMs) {
      const at = now();
      if (domain) {
        let id = getCookie(names.sid);
        const last = Number(getCookie(names.sts));
        if (!id || !last || at - last > timeoutMs) {
          id = newTrackerId();
          // A new session takes its own referrer and campaign.
          clearAttribution();
        }
        const maxAge = Math.round(timeoutMs / 1000);
        setCookie(names.sid, id, maxAge);
        setCookie(names.sts, String(at), maxAge);
        return id;
      }
      let id = read(tab(), keys.session);
      const last = Number(read(tab(), keys.sessionAt));
      if (!id || !last || at - last > timeoutMs) {
        id = newTrackerId();
        write(tab(), keys.session, id);
      }
      write(tab(), keys.sessionAt, String(at));
      return id;
    },
    clearSession() {
      if (domain) {
        setCookie(names.sid, "", 0);
        setCookie(names.sts, "", 0);
        clearAttribution();
      } else {
        write(tab(), keys.session, null);
        write(tab(), keys.sessionAt, null);
        write(tab(), keys.referrer, null);
      }
    },
    resetVisitor() {
      forgetWebVisitor({ ...options, host });
      const id = newTrackerId();
      home.setVisitor(id);
      return id;
    },
    viewFields() {
      const utm = campaign();
      return {
        hostname: host.location.hostname,
        referrer: originalReferrer(),
        queryString: utmQuery(host.location.search),
        screenWidth: host.screen.width,
        screenHeight: host.screen.height,
        ...(utm ? { utmParams: utm } : {}),
      };
    },
    eventFields: () => ({ hostname: host.location.hostname, queryString: utmQuery(host.location.search) }),
    now,
    ...(options.setTimer ? { setTimer: options.setTimer } : {}),
    ...(options.clearTimer ? { clearTimer: options.clearTimer } : {}),
  };

  const tracker = createTracker(home, options.sessionTimeoutMs ? { sessionTimeoutMs: options.sessionTimeoutMs } : {});

  const onVisibility = () => {
    if (host.document.visibilityState === "hidden") tracker.hidden();
    else if (host.document.visibilityState === "visible") tracker.shown();
  };
  const onHide = () => tracker.hidden();
  const onClick = () => tracker.tap();
  host.document.addEventListener("visibilitychange", onVisibility);
  host.addEventListener("pagehide", onHide);
  host.document.addEventListener("click", onClick, { capture: true, passive: true });

  return {
    ...tracker,
    stop() {
      tracker.stop();
      host.document.removeEventListener("visibilitychange", onVisibility);
      host.removeEventListener("pagehide", onHide);
      host.document.removeEventListener("click", onClick, { capture: true });
    },
  };
}
