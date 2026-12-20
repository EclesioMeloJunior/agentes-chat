import { useMemo } from "react";
import type { WorkItem } from "../agents/logic";
import type { ConversationRow } from "./logic";
import { indexAgentRows } from "./now";
import type { WaitingItem } from "./waiting";

/**
 * What each agent DM says instead of its last message (it waits on you, waits for its offline computer, or
 * what the agent is doing). Look up only the rows actually drawn.
 */
export function useAgentRowStates(
  work: WorkItem[],
  waiting: WaitingItem[],
  offline?: ReadonlyMap<string, { name: string }>,
) {
  return useMemo(() => {
    const read = indexAgentRows(work, waiting, offline);
    return (row: ConversationRow) =>
      row.kind === "dm" && row.with.type === "agent" ? read(row.with.id, row.channelId) : undefined;
  }, [work, waiting, offline]);
}
