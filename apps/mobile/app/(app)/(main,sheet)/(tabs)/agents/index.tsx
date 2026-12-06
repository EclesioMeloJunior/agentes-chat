import { AgentsScreen } from "@/features/agents/AgentsScreen";
import { useDocked } from "@/features/dock/here";
import { SectionRoot } from "@/features/dock/SectionBar";
import { useTabRootShown } from "@/features/launch/tab-root";

/**
 * Agents. Drawn once shown or once the app has launched (`useTabRootShown`); on the iPhone's toolbar only once shown,
 * the Agents sheet drawing its screen there.
 */
export default function AgentsTab() {
  const docked = useDocked();
  const shown = useTabRootShown(!docked);
  return shown ? (
    <SectionRoot section="agents">
      <AgentsScreen />
    </SectionRoot>
  ) : null;
}
