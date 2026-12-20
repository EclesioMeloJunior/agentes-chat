import type { Me, OrgSummary } from "@agenteschat/client";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { usePresenceQueries } from "@/hooks/presence-queries";
import { DirectoryContext, useDirectoryData } from "@/hooks/useDirectory";

interface Membership {
  org: OrgSummary;
  me: Me;
}

interface OrgContextValue extends Membership {
  presence: ReturnType<typeof usePresenceQueries>;
}

const OrgContext = createContext<OrgContextValue | null>(null);

export function OrgProvider({ org, me, children }: Membership & { children: ReactNode }) {
  // Stable across the layout's re-renders (every navigation): every row and avatar reads it.
  const presence = usePresenceQueries(org.id);
  const value = useMemo(() => ({ org, me, presence }), [org, me, presence]);
  // Keep the socket mounted through a suspension so we hear when it ends. Only the directory reads pause.
  const directory = useDirectoryData(org.id, org.standing?.state !== "suspended");
  return (
    <OrgContext.Provider value={value}>
      <DirectoryContext.Provider value={directory}>{children}</DirectoryContext.Provider>
    </OrgContext.Provider>
  );
}

/** The current organization and the signed-in person, inside `/org/$orgId/*`. */
export function useOrg(): OrgContextValue {
  const value = useContext(OrgContext);
  if (!value) throw new Error("useOrg must be used inside an organization route");
  return value;
}

/** The same, or null outside a workspace's context (the onboarding's first steps). */
export const useOrgIfAny = () => useContext(OrgContext);
