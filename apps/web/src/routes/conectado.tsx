import { createFileRoute } from "@tanstack/react-router";
import { ConnectedTabPage } from "@/pages/ConnectedTabPage";

/**
 * `/conectado`: where a sign-in through the computer lands in the tab it opened (ADR 0299), `?connected=` or
 * `?connector_error=` added by the callback. It reads nothing: the page that started it does the rest.
 */
export const Route = createFileRoute("/conectado")({
  validateSearch: (search: Record<string, unknown>): { connector_error?: string } =>
    typeof search.connector_error === "string" ? { connector_error: search.connector_error.slice(0, 100) } : {},
  component: function ConnectedTab() {
    return <ConnectedTabPage error={Route.useSearch().connector_error} />;
  },
});
