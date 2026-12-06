import { useLocalSearchParams } from "expo-router";
import { useDocked } from "@/features/dock/here";
import { SectionRoot } from "@/features/dock/SectionBar";
import { DriveScreen } from "@/features/drive/DriveScreen";
import { useTabRootShown } from "@/features/launch/tab-root";
import { isSafeId } from "@/features/shared/logic";

/**
 * Drive, the second tab (`/drive`; deep link `agenteschat://drive`): the workspace's files at the top level.
 * `?artifact=<id>` ("View in Drive" in the file viewer) outlines that item. A folder is a screen of its own, pushed over
 * the tabs (`folder/[id]`). Drawn once shown or once the app has launched (`useTabRootShown`); on the iPhone's toolbar
 * only once shown, the Drive's sheet drawing its screen there.
 */
export default function DriveTab() {
  const { artifact } = useLocalSearchParams<{ artifact?: string }>();
  const docked = useDocked();
  const shown = useTabRootShown(!docked);
  return shown ? (
    <SectionRoot section="drive">
      <DriveScreen highlightId={isSafeId(artifact) ? artifact : null} />
    </SectionRoot>
  ) : null;
}
