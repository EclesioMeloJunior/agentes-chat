import type { NotebookPage } from "../api/types";

/**
 * The pages of an agent's notebook its Memória shows (web and phone): the shared one when the viewer edits the agent,
 * and the viewer's own once the agent noted something in their DM. None: nothing to show.
 */
export function notebookPages(notebook: { shared: NotebookPage | null; mine: NotebookPage } | undefined) {
  if (!notebook) return [];
  return [
    ...(notebook.shared ? [{ which: "shared" as const, page: notebook.shared }] : []),
    ...(notebook.mine.content ? [{ which: "mine" as const, page: notebook.mine }] : []),
  ];
}
