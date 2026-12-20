/**
 * Where a connector's OAuth round trip lands. The web app: a path on our site (the callback finishes with the
 * browser's session). The phone app and the desktop app's window: the system browser has no session of ours, so
 * the callback hands the code and state back to the app through its deep link, and the app finishes with its own
 * session (`POST …/connectors/oauth/complete`): the state is still bound to the person who started it, so a code
 * caught by anyone else can't be used.
 */

/**
 * The port the desktop app listens on, on this computer only, for a sign-in that comes back through it (ADR 0299).
 * Fixed: authorization servers match return addresses exactly. Mirror: `PORT` in apps/desktop/src-tauri/src/oauth_relay.rs.
 */
export const RELAY_PORT = 47823;

/** How a vendor writes this computer's address in a return it takes: `127.0.0.1` (RFC 8252 §8.3) or `localhost`. */
export type RelayHost = "127.0.0.1" | "localhost";

/** The return address the desktop app catches and hands on to this server's callback (ADR 0299). */
export const relayRedirectUri = (host: RelayHost = "127.0.0.1") =>
  `http://${host}:${RELAY_PORT}/api/app/connectors/oauth/callback`;

/** Both spellings, registered with every new client so a vendor that takes one of them can be signed in to later. */
export const RELAY_REDIRECT_URIS = [relayRedirectUri("127.0.0.1"), relayRedirectUri("localhost")];

/** A sign-in started to come back through the desktop app. */
export const isRelayRedirect = (uri: string | null | undefined) => Boolean(uri && RELAY_REDIRECT_URIS.includes(uri));

/**
 * Where a sign-in through the computer started on a web page lands, in the tab it opened (apps/web ConnectedTabPage):
 * the page that started it stays open and hears that it ended.
 */
export const RELAY_TAB_RETURN = "/conectado";

/** Stored as the state's `returnTo` when the phone app started the authorization. */
export const APP_OAUTH_RETURN = "app:connectors";

/** The phone app's deep link (its scheme in apps/mobile/app.config.ts) that receives `state` and `code`. */
export const APP_OAUTH_REDIRECT = "agenteschat://connectors/oauth";

/**
 * The phone app's deep link for a mailbox connected on its first run (ADR 0264's addendum): the app's own sign-in
 * session hands it back to the step it started on, with `mail` (`connected` or `failed`) and `account`. Nothing else
 * opens it: the app follows it to no screen.
 */
export const APP_MAIL_REDIRECT = "agenteschat://first-run/return";

/** The first run's mailbox return, as the phone app reads it (`APP_MAIL_REDIRECT`). */
export const appMailRedirect = (ok: boolean, accountId: string) =>
  `${APP_MAIL_REDIRECT}?mail=${ok ? "connected" : "failed"}&account=${encodeURIComponent(accountId)}`;

/**
 * The start of the state's `returnTo` when the desktop app's window started the authorization (ADR 0036): the
 * path on our site to land on follows (`desktop:/org/…/settings/connectors`).
 */
export const DESKTOP_OAUTH_RETURN = "desktop:";

/**
 * The desktop app's deep link (its scheme in apps/desktop tauri.conf.json, read by deep_link.rs) that receives
 * `org`, `state` and `code`: the app opens them in its window, which finishes with the window's session.
 */
export const DESKTOP_OAUTH_REDIRECT = "agenteschat://desktop/connectors/oauth";

/**
 * Stored as the state's `returnTo` when a `connect` page of the outside chat (ADR 0187 §12) started the authorization:
 * the browser there has no session of ours either, so the callback hands the code and state to `/v`, whose tab holds
 * the page's session and finishes with it (`POST /view/connect/complete`).
 */
export const VIEW_OAUTH_RETURN = "view:";

const sitePath = (input: string | undefined): input is string =>
  Boolean(input?.startsWith("/") && !input.startsWith("//") && !input.startsWith("/\\"));

/** A safe `returnTo`: an app's marker, or a path on our site (never another host); "/" otherwise. */
export function oauthReturnTo(input: string | undefined): string {
  if (input === APP_OAUTH_RETURN || input === VIEW_OAUTH_RETURN) return input;
  if (input?.startsWith(DESKTOP_OAUTH_RETURN)) {
    const path = input.slice(DESKTOP_OAUTH_RETURN.length);
    return DESKTOP_OAUTH_RETURN + (sitePath(path) ? path : "/");
  }
  return sitePath(input) ? input : "/";
}

/** The authorization was started by the phone app. */
export const isAppReturn = (returnTo: string) => returnTo === APP_OAUTH_RETURN;

/** The authorization was started by a `connect` page of the outside chat. */
export const isViewReturn = (returnTo: string) => returnTo === VIEW_OAUTH_RETURN;

/**
 * The page's address with what the provider sent back (or why it refused), in the fragment, which reaches no server
 * and no log. `iss` (RFC 9207) goes on too: a sign-in through the computer (ADR 0299) is checked again where it
 * finishes, since an address pasted there brings its own.
 */
export function viewOAuthRedirect(
  base: string,
  input: { state?: string; code?: string; iss?: string; error?: string },
): string {
  const params = new URLSearchParams();
  if (input.error) params.set("oauth_error", input.error);
  if (input.state) params.set("oauth_state", input.state);
  if (input.code) params.set("oauth_code", input.code);
  if (input.iss) params.set("oauth_iss", input.iss);
  return `${base.replace(/\/$/, "")}/v/connect#${params}`;
}

/** The authorization was started by the desktop app's window. */
export const isDesktopReturn = (returnTo: string) => returnTo.startsWith(DESKTOP_OAUTH_RETURN);

/** The path on our site a desktop authorization lands on once finished. */
export const desktopReturnPath = (returnTo: string) => returnTo.slice(DESKTOP_OAUTH_RETURN.length) || "/";

/**
 * The app's deep link with what the provider sent back (or why it refused). GitHub's return from installing the
 * GitHub App adds its `installation_id` (the app finishes with `…/github-app/complete`).
 */
export function appOAuthRedirect(input: { state?: string; code?: string; error?: string; installationId?: number }) {
  const url = new URL(withParams(APP_OAUTH_REDIRECT, input));
  if (input.installationId) url.searchParams.set("installation_id", String(input.installationId));
  return url.toString();
}

/**
 * The desktop app's deep link with the organization and what the provider sent back (or why it refused), `iss` with it
 * as for `viewOAuthRedirect`.
 */
export function desktopOAuthRedirect(input: {
  org: string;
  state?: string;
  code?: string;
  iss?: string;
  error?: string;
}): string {
  return withParams(DESKTOP_OAUTH_REDIRECT, input);
}

/**
 * The browser's page the desktop app's link goes through (apps/web DesktopBackPage), so the tab says the person went
 * back to the app instead of standing on the provider's last page. The link rides in the fragment, which reaches no
 * server.
 */
export const desktopBackPage = (base: string, link: string) =>
  `${base.replace(/\/$/, "")}/desktop/back#${encodeURIComponent(link)}`;

/** The desktop app's link inside `desktopBackPage`'s address. */
export const desktopBackLink = (page: string) => decodeURIComponent(new URL(page).hash.slice(1));

/**
 * A mailbox's return from Composio (mail accounts.ts) rides the same link. The callback has read the account
 * already, so the link only says how it went: `state=mail` and `code=connected|failed`, in the fields the apps
 * pass on (deep_link.rs). apps/web DesktopConnectorPage.tsx reads it.
 */
export const DESKTOP_MAIL_STATE = "mail";

/** The desktop app's deep link after a mailbox's return; no organization when the mailbox wasn't found. */
export const desktopMailRedirect = (org: string | undefined, ok: boolean) =>
  desktopOAuthRedirect({ org: org ?? "", state: DESKTOP_MAIL_STATE, code: ok ? "connected" : "failed" });

/**
 * GitHub's returns for the GitHub App (apps/server github-app.ts: installing it, creating the server's own) ride the
 * same link. The callback has finished already, so the link only says how it went: `state=github_app` with
 * `code=installed|created`, or `error=` the web's `github_app_error` reason. apps/web DesktopConnectorPage.tsx reads it.
 */
export const DESKTOP_GITHUB_APP_STATE = "github_app";

/** The desktop app's deep link after a GitHub App return; no organization when the return names none. */
export const desktopGitHubAppRedirect = (org: string | undefined, result: { code: string } | { error: string }) =>
  desktopOAuthRedirect({ org: org ?? "", state: DESKTOP_GITHUB_APP_STATE, ...result });

/** The organization a path on our site is in (`/org/<id>/…`). */
export const orgInPath = (path: string) => /^\/org\/([^/?#]+)/.exec(path)?.[1];

function withParams(
  link: string,
  input: { org?: string; state?: string; code?: string; iss?: string; error?: string },
) {
  const url = new URL(link);
  if (input.org) url.searchParams.set("org", input.org);
  if (input.error) url.searchParams.set("error", input.error);
  if (input.state) url.searchParams.set("state", input.state);
  if (input.code) url.searchParams.set("code", input.code);
  if (input.iss) url.searchParams.set("iss", input.iss);
  return url.toString();
}
