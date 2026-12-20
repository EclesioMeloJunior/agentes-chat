import { createFileRoute, redirect } from "@tanstack/react-router";
import { notificationsSearch } from "@/lib/push-open";

/** Old links keep the agent whose change they opened, now in the inbox. */
export const Route = createFileRoute("/org/$orgId/proposals")({
  validateSearch: (search: Record<string, unknown>) =>
    notificationsSearch({ filter: "proposals", agent: search.agent }),
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: "/org/$orgId/notifications",
      params,
      search,
      replace: true,
    });
  },
});
