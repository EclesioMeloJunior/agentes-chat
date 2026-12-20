import type { Mission } from "@agenteschat/client";
import { useMissionList } from "@agenteschat/client";
import { useOrg } from "@/components/org-context";
import "./missions.css";

/** The missions that wait on you (`status=waiting_you`, ADR 0029): only those you own or decide in. */
export function useMissionsWaitingYou() {
  const { org } = useOrg();
  const list = useMissionList(org.id, { status: "waiting_you", limit: 50 });
  const missions: Mission[] = (list.data?.missions ?? []).filter((m) => m.canAct);
  return { list, missions };
}

/** Missions with a decision or review waiting on you. */
export const missionsWaiting = (missions: Mission[]) =>
  missions.filter((m) => m.pending.decisions + m.pending.provisional + m.pending.reviews > 0);
