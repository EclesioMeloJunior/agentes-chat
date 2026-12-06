import { useApi, useAuthConfig, useMe } from "@agenteschat/client";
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
 * here unless the signed-in person turned it off, identifies who signs in, starts a new visitor on signing out, and
 * says each route's view by its template (`/org/$orgId/c/$channelId`, never the address). Where the server doesn't
 * collect, the tracker never loads, and whatever a screen said waits in `analytics` and goes nowhere.
 */
export function useAnalytics() {
  const api = useApi();
  const cookies = useAuthConfig().data?.productAnalytics ?? null;
  const me = useMe();
  const user = me.data?.user;
  // Nothing is decided until `me` answered: calls made meanwhile wait (`createAnalytics`).
  const personId = me.isPending ? undefined : (user?.id ?? null);
  const allows = user?.productAnalytics !== false;
  const prefix = cookies?.cookiePrefix;
  const domain = cookies?.cookieDomain ?? null;
  useEffect(() => {
    if (!prefix || personId === undefined) return;
    let gone = false;
    void load().then(({ settleAnalytics }) => {
      if (gone) return;
      const person = personId ? { id: personId, allows } : null;
      settleAnalytics({ collects: true, person }, api, { cookiePrefix: prefix, cookieDomain: domain });
    });
    return () => {
      gone = true;
    };
  }, [prefix, domain, personId, allows, api]);

  const template = useRouterState({ select: (s) => s.matches.at(-1)?.fullPath });
  useEffect(() => {
    if (!prefix || !template) return;
    const path = viewPath(template);
    if (STEPPED.has(path)) return;
    void load().then(({ viewRoute }) => viewRoute(path));
  }, [prefix, template]);
}
