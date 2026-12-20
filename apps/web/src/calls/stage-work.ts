import { type CallWork, isLiveFileKind, useArtifact } from "@agenteschat/client";
import { useOrg } from "@/components/org-context";

/**
 * Whether the stage shows the work: the file is one this person may open. While it loads the stage already makes it
 * room (its skeleton), and a file they can't open leaves the stage to the tiles.
 */
export function useStageWork(work: CallWork | null | undefined): CallWork | null {
  const { org } = useOrg();
  const query = useArtifact(org.id, work?.fileId ?? null);
  if (!work || query.isError) return null;
  if (query.data && !isLiveFileKind(query.data.kind)) return null;
  return work;
}
