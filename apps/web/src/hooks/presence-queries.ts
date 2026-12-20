import { agentStatusQuery, aiStatusQuery, peopleQuery, useApi } from "@agenteschat/client";
import { QueryObserver, useQueryClient } from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";

/**
 * One observer per workspace list. The first visible reader subscribes to the query, the last one releases it.
 * Index the response once so each avatar and author line can read just its own record, including on live updates.
 * Only the sidebar polls agent statuses.
 */
export function usePresenceQueries(orgId: string) {
  const api = useApi();
  const client = useQueryClient();
  return useMemo(
    () => ({
      people: new QueryObserver(client, {
        ...peopleQuery(api, orgId),
        select: (rows) => new Map(rows.map((person) => [person.userId, person])),
      }),
      agents: new QueryObserver(client, {
        ...agentStatusQuery(api, orgId),
        refetchInterval: false,
        select: (rows) => new Map(rows.map((agent) => [agent.agentId, agent])),
      }),
      ai: new QueryObserver(client, {
        ...aiStatusQuery(api, orgId),
        select: (status) => new Map(status.agents.map((a) => [a.agentId, a.state])),
      }),
    }),
    [client, api, orgId],
  );
}

const skip = () => () => {};

/** Undefined while the list loads, null when the workspace doesn't include this actor. */
export function usePresenceEntry<T>(
  query: {
    subscribe(listener: () => void): () => void;
    getCurrentResult(): { data: ReadonlyMap<string, T> | undefined };
  },
  id: string | null | undefined,
) {
  return useSyncExternalStore(id ? query.subscribe : skip, () => {
    const index = query.getCurrentResult().data;
    return id && index ? (index.get(id) ?? null) : undefined;
  });
}
