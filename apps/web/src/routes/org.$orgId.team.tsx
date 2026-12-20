import { createFileRoute } from "@tanstack/react-router";
import { Main } from "@/components/Main";
import { TeamPage } from "@/pages/TeamPage";

/** Equipe: the agents grouped by their person, and who consulted whom. `?view=` opens one of its views. */
export const Route = createFileRoute("/org/$orgId/team")({
  validateSearch: (search: Record<string, unknown>): { view?: string } =>
    typeof search.view === "string" ? { view: search.view } : {},
  component: function Team() {
    return (
      <Main>
        <TeamPage view={Route.useSearch().view} />
      </Main>
    );
  },
});
