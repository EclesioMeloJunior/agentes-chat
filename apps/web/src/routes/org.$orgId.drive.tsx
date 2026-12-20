import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Main } from "@/components/Main";
import { openSearch } from "@/lib/open-param";
import { DrivePage } from "@/pages/DrivePage";

/** A message's or a conversation's id, as the address carries it. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Drive: every artifact the viewer can see. `?artifact=…&v=…` opens one (shared links), `&m=…` a picture's, a video's
 * or a PDF's comments at that message (ADR 0208); `?open=…` its details; `?folder=…` is the folder shown (the
 * browser's back goes up the path); `?in=…` opens it on one conversation's files (a conversation's "See all").
 */
export const Route = createFileRoute("/org/$orgId/drive")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { artifact?: string; v?: number; m?: string; open?: string | number; folder?: string; in?: string } => ({
    ...openSearch(search),
    folder: typeof search.folder === "string" ? search.folder : undefined,
    artifact: typeof search.artifact === "string" ? search.artifact : undefined,
    v: typeof search.v === "number" && search.v > 0 ? search.v : undefined,
    m: typeof search.m === "string" && ID.test(search.m) ? search.m : undefined,
    in: typeof search.in === "string" && ID.test(search.in) ? search.in : undefined,
  }),
  component: function Page() {
    const { artifact, v, m, folder, in: conversation } = Route.useSearch();
    const navigate = useNavigate({ from: Route.fullPath });
    return (
      <Main>
        <DrivePage
          open={artifact ? { id: artifact, version: v, at: m } : undefined}
          folder={folder ?? null}
          {...(conversation ? { conversation } : {})}
          onFolder={(id) => void navigate({ search: (s) => ({ ...s, folder: id ?? undefined }) })}
        />
      </Main>
    );
  },
});
