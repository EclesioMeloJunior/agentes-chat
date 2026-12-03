import { useLocalSearchParams } from "expo-router";
import { DriveScreen } from "@/features/drive/DriveScreen";
import { useTabRootShown } from "@/features/launch/tab-root";
import { isSafeId } from "@/features/shared/logic";

/**
 * Drive, the second tab (`/drive`; deep link `agenteschat://drive`): the workspace's files at the top level.
 * `?artifact=<id>` ("Ver no Drive" in the file viewer) outlines that item. A folder is a screen of its own, pushed over
 * the tabs (`folder/[id]`). Drawn once shown or once the app has launched (`useTabRootShown`).
 */
export default function DriveTab() {
  const { artifact } = useLocalSearchParams<{ artifact?: string }>();
  return useTabRootShown() ? <DriveScreen highlightId={isSafeId(artifact) ? artifact : null} /> : null;
}
