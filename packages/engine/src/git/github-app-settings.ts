import { createHmac, timingSafeEqual } from "node:crypto";
import type { KeyWrapper } from "@agenteschat/adapters";
import { type Database, type Executor, eq, schema } from "@agenteschat/db";
import { type AuditEntry, auditEveryOrg } from "../audit";
import { deriveSecret, type KeyPurpose, openSecret, sealSecret } from "../crypto";
import { ConflictError, ValidationError } from "../errors";
import {
  appRegistration,
  forgetAllInstallationTokens,
  type GitHubAppConfig,
  type GitHubHttp,
  githubAppCallbackUri,
} from "./github-app";

const { instanceSecrets } = schema;

/**
 * The server's GitHub App (ADR 0156): `GITHUB_APP_*` when set, else the one the server's pinned owner made from
 * Settings with GitHub's manifest flow, kept like the Jev key (ADR 0073): sealed, never returned (only its public
 * slug and page), read again a minute after the last read, so a server that didn't make it sees it too.
 */

/** `invalid`: a saved app that doesn't open on this server (another `AGENTES_SECRET`). */
export interface GitHubAppSetupView {
  source: "env" | "settings" | null;
  slug: string | null;
  htmlUrl: string | null;
  state: "off" | "ok" | "invalid";
}

export interface GitHubAppSettings {
  /** Resolves once the saved app was read, so `current()` is right from the first request. */
  ready(): Promise<void>;
  /** The app for a call now; null: none. Synchronous: a saved app read a minute ago is read again behind the call. */
  current(): GitHubAppConfig | null;
  view(): Promise<GitHubAppSetupView>;
  /** Keeps the app GitHub made from the manifest (`github_app_env` while the env vars are set). */
  save(app: GitHubAppConfig, userId: string): Promise<GitHubAppSetupView>;
  remove(userId: string): Promise<GitHubAppSetupView>;
  /**
   * Keeps callback URLs the saved app has on GitHub (`callbackUrls`): GitHub can't be asked, so its owner says they
   * added one. False without a saved app that opens here.
   */
  addCallbacks(urls: string[], userId: string | null): Promise<boolean>;
}

const NAME = "github_app";
const AAD = `instance-secret|${NAME}`;
const REREAD_MS = 60_000;

const envError = () =>
  new ConflictError("The GitHub App is set in this server's settings (GITHUB_APP_ID).", "github_app_env");

/** Deletes the saved app, with a row in each organization's log. Processes drop it at their next read. */
export async function deleteGitHubAppSettings(tx: Executor, actor: AuditEntry["actor"]) {
  const [gone] = await tx
    .delete(instanceSecrets)
    .where(eq(instanceSecrets.name, NAME))
    .returning({ slug: instanceSecrets.keyHint });
  if (gone) await auditEveryOrg(tx, NAME, actor, "github_app.settings_removed", { slug: gone.slug });
}

function parseSaved(json: string): GitHubAppConfig | null {
  const v = JSON.parse(json) as Partial<GitHubAppConfig>;
  return typeof v.appId === "string" && typeof v.privateKey === "string" ? (v as GitHubAppConfig) : null;
}

export function createGitHubAppSettings(deps: {
  db: Database;
  keyWrapper: KeyWrapper;
  keyWrappers: KeyWrapper[];
  /** `githubAppConfig(config)`: wins over a saved app. */
  env: GitHubAppConfig | null;
  now?: () => number;
}): GitHubAppSettings {
  const now = deps.now ?? Date.now;
  const env = deps.env;
  /** The saved row as last read; `app` is null when it doesn't open. */
  let saved: { app: GitHubAppConfig | null; slug: string; at: number } | null = null;
  let readAt = Number.NEGATIVE_INFINITY;
  let reading: Promise<void> | null = null;
  /** Saves and removals made here: a read that began before one of them is older than what it changed. */
  let changes = 0;

  const changed = (next: typeof saved) => {
    forgetAllInstallationTokens();
    saved = next;
    readAt = now();
    changes++;
  };

  async function read() {
    const before = changes;
    const [row] = await deps.db.select().from(instanceSecrets).where(eq(instanceSecrets.name, NAME));
    const at = row ? row.updatedAt.getTime() : null;
    let opened: GitHubAppConfig | null | undefined;
    if (row && saved?.at !== at) {
      opened = await openSecret(deps.keyWrappers, row, AAD)
        .then(parseSaved)
        .catch(() => null);
    }
    if (before !== changes) return;
    readAt = now();
    if (!row || at === null) {
      if (saved) forgetAllInstallationTokens();
      saved = null;
    } else if (opened !== undefined) {
      forgetAllInstallationTokens();
      saved = { app: opened, slug: row.keyHint, at };
    }
  }
  const refresh = () => {
    if (env || now() - readAt < REREAD_MS) return Promise.resolve();
    reading ??= read().finally(() => {
      reading = null;
    });
    return reading;
  };
  const initial = refresh();
  initial.catch(() => {});

  const snapshot = (): GitHubAppSetupView => {
    if (env) return { source: "env", slug: env.slug ?? null, htmlUrl: env.htmlUrl ?? null, state: "ok" };
    if (!saved) return { source: null, slug: null, htmlUrl: null, state: "off" };
    return {
      source: "settings",
      slug: saved.slug,
      htmlUrl: saved.app?.htmlUrl ?? null,
      state: saved.app ? "ok" : "invalid",
    };
  };

  return {
    ready: () => initial,
    current() {
      if (env) return env;
      refresh().catch(() => {});
      return saved?.app ?? null;
    },
    async view() {
      await refresh();
      return snapshot();
    },
    async save(app, userId) {
      if (env) throw envError();
      const values = {
        ...(await sealSecret(deps.keyWrapper, JSON.stringify(app), AAD)),
        keyHint: app.slug ?? app.appId,
        updatedBy: userId,
        updatedAt: new Date(now()),
      };
      await deps.db.transaction(async (tx) => {
        await tx
          .insert(instanceSecrets)
          .values({ name: NAME, ...values })
          .onConflictDoUpdate({ target: instanceSecrets.name, set: values });
        await auditEveryOrg(tx, NAME, { type: "person", id: userId }, "github_app.settings_saved", {
          slug: values.keyHint,
        });
      });
      changed({ app, slug: values.keyHint, at: values.updatedAt.getTime() });
      return snapshot();
    },
    async addCallbacks(urls, userId) {
      if (env) throw envError();
      await refresh();
      const app = saved?.app;
      if (!saved || !app) return false;
      const next = { ...app, callbackUrls: [...new Set([...(app.callbackUrls ?? []), ...urls])] };
      const updatedAt = new Date(now());
      const sealed = await sealSecret(deps.keyWrapper, JSON.stringify(next), AAD);
      await deps.db
        .update(instanceSecrets)
        .set({ ...sealed, ...(userId ? { updatedBy: userId } : {}), updatedAt })
        .where(eq(instanceSecrets.name, NAME));
      // The same app: its installation tokens stay good.
      saved = { app: next, slug: saved.slug, at: updatedAt.getTime() };
      readAt = now();
      changes++;
      return true;
    },
    async remove(userId) {
      if (env) throw envError();
      await deps.db.transaction((tx) => deleteGitHubAppSettings(tx, { type: "person", id: userId }));
      changed(null);
      return snapshot();
    },
  };
}

// ── Manifest flow (https://docs.github.com/apps/sharing-github-apps/registering-a-github-app-from-a-manifest) ──

const APP_NAME_MAX = 34;

export const githubAppManifestCallbackUri = (publicUrl: string) =>
  `${publicUrl.replace(/\/$/, "")}/api/app/github-app/manifest/callback`;

/**
 * agentes.chat's own app's permissions (ADR 0156), by GitHub's manifest names (Variables is `actions_variables`).
 * Never Codespaces (agents have their own computers, and Codespaces bill the organization) nor an organization's
 * administration, secrets, variables, runners or webhooks. Each call's token asks only what its tool needs
 * (`github-call.ts`).
 */
const APP_PERMISSIONS = {
  actions: "write",
  administration: "write",
  attestations: "write",
  checks: "write",
  security_events: "write",
  statuses: "write",
  contents: "write",
  repository_custom_properties: "write",
  vulnerability_alerts: "write",
  dependabot_secrets: "write",
  deployments: "write",
  discussions: "write",
  environments: "write",
  issues: "write",
  merge_queues: "write",
  packages: "write",
  pages: "write",
  repository_projects: "write",
  pull_requests: "write",
  repository_advisories: "write",
  secret_scanning_alerts: "write",
  secrets: "write",
  actions_variables: "write",
  repository_hooks: "write",
  workflows: "write",
  metadata: "read",
  members: "read",
  organization_projects: "write",
} as const;

/**
 * What happens on GitHub that agents hear (`github-events.ts`), by GitHub's event names: comments, reviews and new
 * items that name the app, items being merged or closed, and checks that fail on an agent's own branch (a code
 * session's, ADR 0215; the Checks permission covers it). agentes.chat's own app subscribes to the same.
 */
export const GITHUB_APP_EVENTS = [
  "issues",
  "issue_comment",
  "pull_request",
  "pull_request_review",
  "pull_request_review_comment",
  "pull_request_review_thread",
  "discussion",
  "discussion_comment",
  "check_run",
] as const;

/** The app's settings page on GitHub, under the account that owns it (a person's, or an organization's). */
export const githubAppSettingsUrl = (slug: string, owner: { login: string; type: string } | null) =>
  owner?.type === "Organization"
    ? `https://github.com/organizations/${encodeURIComponent(owner.login)}/settings/apps/${encodeURIComponent(slug)}`
    : `https://github.com/settings/apps/${encodeURIComponent(slug)}`;

/**
 * What GitHub says of the app (`GET /app`): the account that owns it, its settings page, and the events it lacks
 * (GitHub keeps the events an app was made with: one made from an older manifest, or by hand, has none) with the page
 * where they're ticked, null when it has them all. Null when GitHub didn't answer.
 */
export async function githubAppFacts(app: GitHubAppConfig, http: GitHubHttp) {
  const registered = await appRegistration(app, http);
  if (!registered) return null;
  const settingsUrl = githubAppSettingsUrl(registered.slug, registered.owner);
  const missing = GITHUB_APP_EVENTS.filter((e) => !registered.events.includes(e));
  return {
    owner: registered.owner,
    settingsUrl,
    events: missing.length > 0 ? { missing: [...missing], url: `${settingsUrl}/permissions` } : null,
  };
}

/** The events an app lacks and the page where they're ticked; null when it has them all, or GitHub didn't answer. */
export const missingGitHubAppEvents = async (app: GitHubAppConfig, http: GitHubHttp) =>
  (await githubAppFacts(app, http))?.events ?? null;

/**
 * The app a server's owner creates on GitHub: the permissions, events and addresses agentes.chat's own app is
 * registered with, at this server's `PUBLIC_URL`. A webhook GitHub can't deliver to (no https) is left off: reading the
 * GitHub panel reconciles installations instead.
 */
export function githubAppManifest(publicUrl: string, name?: string) {
  const base = publicUrl.replace(/\/$/, "");
  const host = new URL(base).host;
  const room = APP_NAME_MAX - "agentes.chat ()".length;
  return {
    name: name?.trim().slice(0, APP_NAME_MAX) || `agentes.chat (${host.slice(0, room)})`,
    url: base,
    redirect_url: githubAppManifestCallbackUri(base),
    callback_urls: [githubAppCallbackUri(base)],
    request_oauth_on_install: true,
    setup_on_update: true,
    public: true,
    hook_attributes: { url: `${base}/api/github-app/webhook`, active: base.startsWith("https://") },
    default_permissions: APP_PERMISSIONS,
    default_events: [...GITHUB_APP_EVENTS],
  };
}

/** GitHub's manifest code lasts an hour: so does the state that comes back with it. */
const MANIFEST_STATE_SECONDS = 3600;
/** Linking a GitHub account is one trip to GitHub's authorize page and back. */
const LINK_STATE_SECONDS = 600;

const stateMac = (secret: string, purpose: KeyPurpose, body: string) =>
  createHmac("sha256", Buffer.from(deriveSecret(secret, purpose), "hex"))
    .update(body)
    .digest();

function issueState(
  secret: string,
  purpose: KeyPurpose,
  claims: Record<string, unknown>,
  seconds: number,
  now: number,
) {
  const body = Buffer.from(JSON.stringify({ ...claims, e: Math.floor(now / 1000) + seconds })).toString("base64url");
  return `${body}.${stateMac(secret, purpose, body).toString("base64url")}`;
}

function readState(secret: string, purpose: KeyPurpose, state: string, now: number) {
  const [body = "", mac = "", ...rest] = state.split(".");
  const given = Buffer.from(mac, "base64url");
  const expected = stateMac(secret, purpose, body);
  if (rest.length > 0 || given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof c.u !== "string" || typeof c.r !== "string" || typeof c.e !== "number") return null;
    return c.e * 1000 > now ? c : null;
  } catch {
    return null;
  }
}

/** Where the manifest goes: the person's own GitHub account, or an organization they own there. */
export const manifestTarget = (state: string, org?: string) =>
  `${org ? `https://github.com/organizations/${encodeURIComponent(org)}` : "https://github.com"}/settings/apps/new?state=${encodeURIComponent(state)}`;

/**
 * The manifest flow's `state`: who started it, where they land, the GitHub organization that will own the app (none:
 * their own account) and its name, signed (HMAC of `AGENTES_SECRET`), one hour. The callback needs the same person's
 * session: a leaked state with someone else's code can't plant their app here.
 */
export function issueManifestState(
  secret: string,
  claims: { userId: string; returnTo: string; org?: string; name?: string },
  now = Date.now(),
) {
  const { userId: u, returnTo: r, org: o, name: n } = claims;
  return issueState(secret, "github-app-manifest", { u, r, o, n }, MANIFEST_STATE_SECONDS, now);
}

/** The claims of a valid, unexpired state; null otherwise. */
export function readManifestState(secret: string, state: string, now = Date.now()) {
  const c = readState(secret, "github-app-manifest", state, now);
  if (!c) return null;
  return {
    userId: c.u as string,
    returnTo: c.r as string,
    ...(typeof c.o === "string" ? { org: c.o } : {}),
    ...(typeof c.n === "string" ? { name: c.n } : {}),
  };
}

/** The `state` of linking a person's GitHub account through the app's own sign-in: who, and where they land. */
export const issueGitHubLinkState = (secret: string, claims: { userId: string; returnTo: string }, now = Date.now()) =>
  issueState(secret, "github-account-link", { u: claims.userId, r: claims.returnTo }, LINK_STATE_SECONDS, now);

export function readGitHubLinkState(secret: string, state: string, now = Date.now()) {
  const c = readState(secret, "github-account-link", state, now);
  return c ? { userId: c.u as string, returnTo: c.r as string } : null;
}

/** GitHub's app for a manifest code (`POST /app-manifests/{code}/conversions`): its id, keys and secrets. */
export async function convertGitHubAppManifest(http: GitHubHttp, code: string): Promise<GitHubAppConfig> {
  const res = await http
    .fetch(`${http.apiUrl}/app-manifests/${encodeURIComponent(code)}/conversions`, {
      method: "POST",
      headers: { accept: "application/vnd.github+json", "user-agent": "agentes.chat" },
    })
    .catch(() => null);
  const body = (res?.ok ? await res.json().catch(() => null) : null) as {
    id?: unknown;
    slug?: unknown;
    client_id?: unknown;
    client_secret?: unknown;
    webhook_secret?: unknown;
    pem?: unknown;
    html_url?: unknown;
  } | null;
  const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  if (!body || typeof body.id !== "number" || !text(body.pem) || !text(body.slug)) {
    throw new ValidationError(
      `GitHub didn't create the app (${res ? res.status : "no answer"})`,
      "github_app.manifest_failed",
    );
  }
  return {
    appId: String(body.id),
    privateKey: text(body.pem) as string,
    slug: text(body.slug),
    clientId: text(body.client_id),
    clientSecret: text(body.client_secret),
    webhookSecret: text(body.webhook_secret),
    htmlUrl: text(body.html_url),
  };
}
