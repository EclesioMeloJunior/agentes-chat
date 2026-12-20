import { createFileRoute } from "@tanstack/react-router";
import { EmailUndoPage, GitHubUndoPage, SurfaceUndoPage } from "@/pages/EmailUndoPage";

/**
 * Where an email's undo lands (`?token=`): the notice to an account's old address (“This wasn't me”), or with
 * `kind=surface` the one that says a chat app was linked (ADR 0187), or with `kind=github` the one that says a GitHub
 * account was linked.
 */
export const Route = createFileRoute("/email-undo")({
  validateSearch: (search: Record<string, unknown>): { token?: string; kind?: "surface" | "github" } => ({
    token: typeof search.token === "string" ? search.token : undefined,
    kind: search.kind === "surface" || search.kind === "github" ? search.kind : undefined,
  }),
  component: function EmailUndo() {
    const { token, kind } = Route.useSearch();
    if (kind === "github") return <GitHubUndoPage token={token} />;
    return kind === "surface" ? <SurfaceUndoPage token={token} /> : <EmailUndoPage token={token} />;
  },
});
