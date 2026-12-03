import {
  createErrorReporter,
  type ErrorReporter,
  type ErrorTags,
  newReportId,
  noErrorReports,
  shortErrorId,
} from "@agenteschat/adapters/error-reports";
import type { ErrorReportsConfig } from "@agenteschat/client";
import Constants from "expo-constants";
import { Platform } from "react-native";

type Handler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsLike = { getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void };

/** Reports kept while the server hasn't said yet where they go, at most. */
const MAX_WAITING = 20;

let reporter: ErrorReporter | null = null;
let waiting: { error: unknown; tags: ErrorTags; unhandled: boolean; id: string }[] = [];
let scope: ErrorTags = {};
const listeners = new Set<() => void>();

/**
 * The app's version and its store build ("0.1.11 (42)"): what the error screen shows and the reports go under. The
 * build is the one its workflow set (`IOS_BUILD_NUMBER`, `ANDROID_VERSION_CODE`), absent in a local build.
 */
function appVersion() {
  const config = Constants.expoConfig;
  const build = Platform.OS === "ios" ? config?.ios?.buildNumber : config?.android?.versionCode;
  return { version: config?.version ?? "0", build: build ? String(build) : null };
}

export function appVersionText(): string {
  const { version, build } = appVersion();
  return build ? `${version} (${build})` : version;
}

/**
 * Reports an error of the phone app (ADR 0104): scrubbed as the server's and the web's are, to where the server says
 * (`auth-config`'s `mobileErrorReports`). Kept until that's known, dropped if it says nowhere. Returns the report's id,
 * made here so an error screen can give its code at once (`reportsOn` says whether it goes anywhere).
 */
export function reportError(error: unknown, tags: ErrorTags = {}, unhandled = false): string {
  const id = newReportId();
  const all = { ...scope, os: Platform.OS, error_id: shortErrorId(id), ...tags };
  if (reporter) reporter.capture(error, all, unhandled, id);
  else if (waiting.length < MAX_WAITING) waiting.push({ error, tags: all, unhandled, id });
  return id;
}

/** Whether reports go anywhere: true until the server said nowhere (a code given before then is sent once it says). */
export const reportsOn = () => reporter !== noErrorReports;

/** `listener` hears when the server said where reports go (`useSyncExternalStore`). */
export function onReportsStarted(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Who and where, for the reports from now on: internal ids only. */
export function setErrorScope(next: { orgId?: string; userId?: string }) {
  scope = { org_id: next.orgId, user_id: next.userId };
}

/** Reports go where this server says, under the app's own version; null: nowhere, and what was kept is dropped. */
export async function startErrorReports(config: ErrorReportsConfig | null) {
  const { version, build } = appVersion();
  const next = config
    ? await createErrorReporter({
        dsn: config.dsn,
        environment: config.environment,
        release: `mobile@${version}${build ? `+${build}` : ""}`,
        platform: "javascript",
        runtime: { name: Platform.OS },
      }).catch(() => noErrorReports)
    : noErrorReports;
  reporter = next;
  const kept = waiting;
  waiting = [];
  for (const w of kept) next.capture(w.error, w.tags, w.unhandled, w.id);
  for (const listener of listeners) listener();
}

/**
 * Errors nothing caught (a tap's handler, a timer) are reported too, before the system's handler goes on. A promise
 * nobody awaited never reaches this handler in a release build.
 */
export function catchGlobalErrors() {
  const errorUtils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
  if (!errorUtils) return;
  const next = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error, isFatal) => {
    reportError(error, { fatal: Boolean(isFatal) }, true);
    next(error, isFatal);
  });
}
