import { useAnalyticsPerson, useApi, useAuthConfig } from "@agenteschat/client";
import { useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";

/** The tracker and its glue (`./index`), loaded apart from the first load (`scripts/bundle-budget.ts`). */
const load = () => import("./index");

/**
 * Routes whose steps say their own views (`ANALYTICS_STEPS`): the onboardings. Their route's view would come after
 * their first step's (a parent's effects run after its children's) and replace it.
 */
const STEPPED = new Set(["/onboarding", "/welcome/$orgId"]);

/** A route's template as a view says it: `/org/$orgId/` → `/org/$orgId`. */
const viewPath = (fullPath: string) => fullPath.replace(/\/+$/, "") || "/";

/**
 * Product analytics at the app's root (ADR 0274), only where the server collects: runs the tracker for whoever is
 * here unless the signed-in person turned it off or the law asks first and they didn't say yes, identifies who signs in, starts a new visitor on signing out, and
 * says each route's view by its template (`/org/$orgId/c/$channelId`, never the address). Where the server doesn't
 * collect, the tracker never loads, and whatever a screen said waits in `analytics` and goes nowhere.
 */
export function useAnalytics() {
  const api = useApi();
  const setup = useAuthConfig().data?.analytics ?? null;
  // Nothing is decided until `me` answered: calls made meanwhile wait (`createAnalytics`).
  const { personId, allows, unasked } = useAnalyticsPerson();
  const prefix = setup?.cookiePrefix;
  const domain = setup?.cookieDomain ?? null;
  const asks = setup?.asks === true;
  const scriptUrl = setup?.scriptUrl ?? null;
  const template = useRouterState({ select: (s) => s.matches.at(-1)?.fullPath });
  // The extra script starts only on a workspace's pages (`./page-script`).
  const inWorkspace = template?.startsWith("/org/$orgId") === true;
  useEffect(() => {
    if (!prefix || personId === undefined) return;
    let gone = false;
    void load().then(({ settleAnalytics }) => {
      if (gone) return;
      const person = personId ? { id: personId, allows, unasked } : null;
      settleAnalytics(
        { collects: true, asks, person },
        api,
        { cookiePrefix: prefix, cookieDomain: domain, scriptUrl },
        inWorkspace,
      );
    });
    return () => {
      gone = true;
    };
  }, [prefix, domain, asks, personId, allows, unasked, scriptUrl, inWorkspace, api]);

  useEffect(() => {
    if (!prefix || !template) return;
    const path = viewPath(template);
    if (STEPPED.has(path)) return;
    void load().then(({ viewRoute }) => viewRoute(path));
  }, [prefix, template]);
}
