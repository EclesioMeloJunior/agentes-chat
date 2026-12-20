import { type AnalyticsState, createAnalytics } from "@agenteschat/analytics";
import { createWebTracker, forgetWebVisitor } from "@agenteschat/analytics/web";
import type { ApiClient, AuthConfig } from "@agenteschat/client";
import { settlePageScript } from "./page-script";

/**
 * The web app's product analytics (`@agenteschat/analytics`, ADR 0274), apart from the installation's usage report
 * (`TELEMETRY`): its tracker posts to this server, which forwards to where it collects. Imported by the screens that
 * say something and by the root where the server collects (`./root`), never by the first load's code.
 */
export const analytics = createAnalytics();

/** Brings the tracker in line with what the app knows (`./root`), and the extra script with it (`./page-script`). */
export function settleAnalytics(
  state: AnalyticsState,
  api: ApiClient,
  setup: Omit<NonNullable<AuthConfig["analytics"]>, "asks">,
  inWorkspace: boolean,
) {
  const kept = { prefix: setup.cookiePrefix, cookieDomain: setup.cookieDomain };
  analytics.settle(
    state,
    () => createWebTracker({ send: api.account.track, ...kept }),
    () => forgetWebVisitor(kept),
  );
  settlePageScript(setup.scriptUrl ?? null, analytics.tracker() !== null && Boolean(state.person), inWorkspace);
}

/** Says a route's view (`./root`): its template. */
export const viewRoute = (template: string) => analytics.view(template);
