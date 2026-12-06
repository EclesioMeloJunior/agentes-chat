import { useRef } from "react";

/**
 * The ids a list gained after it first loaded, each with its place among them (a team's channels and agents landing
 * in the sidebar): their rows carry `data-arriving` and open their room instead of pushing the rest down at once.
 * Nothing counts as new before `ready`. `scope` names whose list it is (a workspace, a channel): the component stays
 * mounted when the person switches to another, and that one's list is its first, not a list of arrivals.
 */
export function useArrived(ids: readonly string[], ready: boolean, scope: string): ReadonlyMap<string, number> {
  const first = useRef<{ scope: string; ids: ReadonlySet<string> } | null>(null);
  if (first.current && first.current.scope !== scope) first.current = null;
  if (!first.current && ready) first.current = { scope, ids: new Set(ids) };
  const seen = first.current?.ids;
  const arrived = new Map<string, number>();
  if (seen) for (const id of ids) if (!seen.has(id)) arrived.set(id, arrived.size);
  return arrived;
}
