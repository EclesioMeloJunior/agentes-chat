import { useNotificationCount, useNotifications } from "@agenteschat/client";
import { allItems } from "@agenteschat/client/lib/notifications";

/**
 * How many things wait on me in the inbox: what the notifications count, less an older notice that proposals wait on
 * me. Agents apply their improvements themselves now (ADR 0219), so the inbox doesn't list that notice. `listed` is the
 * list's own count, for while the badge count hasn't come (or failed).
 */
export function useInboxWaiting(orgId: string, listed?: number): number {
  const waiting = useNotificationCount(orgId).data?.waiting ?? listed ?? 0;
  const list = useNotifications(orgId, "waiting");
  const notice = allItems(list.data).some((n) => n.kind === "proposal_waiting" && n.waiting && !n.doneAt);
  return Math.max(0, waiting - (notice ? 1 : 0));
}
