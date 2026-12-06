import { useChannels, useDms, useNotificationCount, useNotifications, useTasksUnread } from "@agenteschat/client";
import { allItems } from "@agenteschat/client/lib/notifications";
import { unreadTotal } from "@agenteschat/client/lib/unread";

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

/**
 * The menu button's count at phone width: every red count behind it. What waits on me in the inbox, the tab title's
 * unread total (DM messages and mentions of me in channels) and mentions of me in tasks (Tarefas' count). Hidden agents
 * only leave out empty DMs, which add nothing here, so none are passed.
 */
export function useWaitingTotal(orgId: string): number {
  const channels = useChannels(orgId).data;
  const dms = useDms(orgId).data;
  const taskMentions = useTasksUnread(orgId).mentions;
  return useInboxWaiting(orgId) + unreadTotal(channels ?? [], dms ?? []) + taskMentions;
}
