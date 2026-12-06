import type { TFunction } from "i18next";
import type { Connection, GitHubAppInfo, GitHubAppInstallation, GitHubAppSetup } from "../api/types";
import { GITHUB_APP_AUTH } from "./connected";
import { joinNames, namesText } from "./format";

/**
 * The GitHub repositories panel (ADR 0156), the same on the web and the phone: what it shows for the organization's
 * installations of the agentes.chat app, from `GET …/github-app` and the organization's GitHub connection.
 */

export interface GitHubAppPanel {
  installations: GitHubAppInstallation[];
  /** The install button an admin gets: the first account, or another one. */
  install: "first" | "more" | null;
  /** The account agents act as today, when nothing is installed yet and the app can be. */
  usingAccount: string | null;
  /** GitHub is the app alone: an admin may connect an account too (what GitHub Projects need). */
  connectAccount: boolean;
  /** No app on this server: its owner makes one (a hint for the admins who aren't the owner). */
  ownerHint: boolean;
  /** Installed, on a server GitHub's webhook doesn't reach: agents read GitHub every minute (`githubApp.polled`). */
  polled: boolean;
}

/** What the panel shows, or null when there is nothing: no app here, none installed, nobody to point to. */
export function githubAppPanel(
  info: GitHubAppInfo | undefined,
  admin: boolean,
  github: Pick<Connection, "authType" | "accountLabel"> | null | undefined,
): GitHubAppPanel | null {
  if (!info) return null;
  const installations = info.installations;
  const ownerHint = admin && !info.installable && !info.setup && info.ownerCreates === true;
  if (!info.installable && installations.length === 0 && !ownerHint) return null;
  const appOnly = github?.authType === GITHUB_APP_AUTH;
  return {
    installations,
    install: admin && info.installable ? (installations.length > 0 ? "more" : "first") : null,
    usingAccount:
      info.installable && installations.length === 0 && github && !appOnly ? (github.accountLabel ?? null) : null,
    connectAccount: admin && appOnly,
    ownerHint,
    polled: installations.length > 0 && info.polled === true,
  };
}

/**
 * The accounts GitHub through the app alone is installed on, as its row says them ("Pelo app agentes.chat em acme e
 * octo-labs"): the server keeps them comma-joined (GitHub logins hold no commas), the first two said, then how many more.
 */
export const appAccountsText = (t: TFunction, accounts: string) =>
  t("githubApp.viaApp", { accounts: namesText(t, accounts.split(", "), 2) });

/** GitHub's own names for the events, as the app's Permissions & events page lists them. */
const GITHUB_EVENT_LABELS: Record<string, string> = {
  issues: "Issues",
  issue_comment: "Issue comment",
  pull_request: "Pull request",
  pull_request_review: "Pull request review",
  pull_request_review_comment: "Pull request review comment",
  pull_request_review_thread: "Pull request review thread",
  discussion: "Discussion",
  discussion_comment: "Discussion comment",
  check_run: "Check run",
};

/** What the server's owner ticks on the app for agents to hear GitHub (`setup.events`); null when nothing is missing. */
export const missingEventsText = (t: TFunction, setup: Pick<GitHubAppSetup, "events"> | null | undefined) =>
  setup?.events?.missing.length
    ? t("githubApp.server.line.events", {
        events: joinNames(
          setup.events.missing.map((e) => GITHUB_EVENT_LABELS[e] ?? e),
          t,
        ),
      })
    : null;

/**
 * What this server's GitHub app still waits on, for its owner in Connectors (web and phone): not created, a saved app
 * this server can't open, events to tick on GitHub, or installed nowhere here; null when nothing.
 */
export function serverAppNeedText(t: TFunction, info: GitHubAppInfo | undefined): string | null {
  const setup = info?.setup;
  if (!setup) return null;
  if (setup.canCreate) return t("connectors.store.appMissing");
  if (setup.state === "invalid") return t("githubApp.server.state.invalid");
  if (missingEventsText(t, setup)) return t("connectors.store.appEvents");
  if (setup.callback) return t("githubApp.callback.need");
  return info.installations.length ? null : t("githubApp.none");
}

/**
 * Until it exists and is installed here, this server's app is a step to set up, never a connection; again once the
 * server's address moved and GitHub lacks its new callback URL.
 */
export const serverAppToSetUp = (info: GitHubAppInfo | undefined) =>
  Boolean(info?.setup && (info.setup.state !== "ok" || !info.installations.length || info.setup.callback));

/** An installation's state: suspended on GitHub, or which of its account's repositories it reaches. */
export const installationReach = (t: TFunction, i: Pick<GitHubAppInstallation, "suspended" | "repositorySelection">) =>
  i.suspended
    ? t("githubApp.suspended")
    : i.repositorySelection === "all"
      ? t("githubApp.allRepos")
      : t("githubApp.someRepos");

/**
 * Before removing an installation: it is uninstalled on GitHub too, and when the app is the organization's only
 * GitHub (`alone`: its last installation, no account connected), GitHub goes with it.
 */
export function removeInstallationText(t: TFunction, account: string, alone: boolean) {
  const text = t("githubApp.removeText", { account });
  return alone ? t("common.joinSentences", { a: text, b: t("githubApp.removeLast") }) : text;
}

/** After removing one: uninstalled on GitHub too, or GitHub didn't confirm it (the way out is its page there). */
export const removedText = (t: TFunction, account: string, uninstalled: boolean) =>
  t(uninstalled ? "githubApp.removed" : "githubApp.notUninstalled", { account });

/**
 * What disconnecting GitHub does to the app (null: nothing to add): the app alone is uninstalled from its accounts;
 * an account's connection goes and agents stay on GitHub through the app.
 */
export function githubDisconnectNote(
  t: TFunction,
  item: { def: { id: string } | null; viaGithubApp?: boolean },
  installations: readonly Pick<GitHubAppInstallation, "accountLogin">[],
) {
  if (item.def?.id !== "github" || installations.length === 0) return null;
  const accounts = joinNames(
    installations.map((i) => i.accountLogin),
    t,
  );
  return t(item.viaGithubApp ? "githubApp.disconnectApp" : "githubApp.disconnectKeepsApp", { accounts });
}

/** GitHub's longest app name. */
const APP_NAME_MAX = 34;

/** The name a new server app gets ("Acme agents"), the workspace's name shortened to fit GitHub's 34 characters. */
export function githubAppName(t: TFunction, workspace: string) {
  const name = t("githubApp.create.name", { workspace });
  if (name.length <= APP_NAME_MAX) return name;
  return t("githubApp.create.name", { workspace: workspace.slice(0, workspace.length - (name.length - APP_NAME_MAX)) });
}

/** The logo GitHub can show for the app, served with the web app (512 × 512). */
export const BOT_LOGO_PATH = "/icon-512.png";

/**
 * What the server's app still asks its owner on GitHub, once GitHub said who owns it: a logo (GitHub shows the owner's
 * picture without one), moving a person's app to the organization it is installed on (`transfer`), and, for an app
 * under a person's account, linking that account when the reader's isn't (`isYou`). Null until GitHub answered.
 */
export function serverAppSteps(info: GitHubAppInfo | undefined) {
  const setup = info?.setup;
  const owner = setup?.owner;
  if (!info || !setup?.settingsUrl || !owner) return null;
  const personal = owner.type === "User";
  const org = personal ? info.installations.find((i) => i.accountType === "Organization")?.accountLogin : undefined;
  return {
    owner: owner.login,
    settingsUrl: setup.settingsUrl,
    transfer: org ? { org, url: `${setup.settingsUrl}/advanced` } : null,
    isYou: personal && info.installable && info.me?.linked === false,
  };
}

/** The reader's GitHub account as the panel says it; null on a server that doesn't say. */
export function githubMeText(t: TFunction, me: GitHubAppInfo["me"]) {
  if (!me) return null;
  if (!me.linked) return t("githubApp.me.notLinked");
  return me.login ? t("githubApp.me.linkedAs", { login: me.login }) : t("githubApp.me.linked");
}

/** A GitHub account's login as GitHub allows them: letters, digits and single hyphens, up to 39. */
export const isGitHubLogin = (login: string) => /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(login);
