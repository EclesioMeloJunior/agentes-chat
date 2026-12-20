import { createFileRoute, redirect } from "@tanstack/react-router";

const text = (v: unknown, max: number) => (typeof v === "string" && v && v.length <= max ? v : undefined);

/**
 * The address the app store had as a page of its own, kept for the links that still name it (ADR 0016 addendum of
 * 2026-12-13): Settings › Apps with the store open over it. `?service=` opens a service's page there (a plugin's sign-in
 * back from X, `?service=plugin:x-api`), `?address=` the connect dialog for a server by that address, through the
 * computer (the phone's link, ADR 0299). A sign-in started on the old page comes back with `?connected`: Settings › Apps
 * reads it itself.
 */
export const Route = createFileRoute("/org/$orgId/connectors")({
  beforeLoad: ({ params, location }) => {
    const search = location.search as Record<string, unknown>;
    const to = { to: "/org/$orgId/settings/$section" as const, params: { orgId: params.orgId, section: "connectors" } };
    const connected = text(search.connected, 200);
    const outcome = text(search.outcome, 40);
    if (connected) throw redirect({ ...to, search: { connected, ...(outcome ? { outcome } : {}) }, replace: true });
    const app = text(search.service, 200);
    const address = text(search.address, 2000);
    throw redirect({
      ...to,
      search: { apps: "store", ...(app ? { app } : {}), ...(address ? { address } : {}) } as never,
      replace: true,
    });
  },
});
