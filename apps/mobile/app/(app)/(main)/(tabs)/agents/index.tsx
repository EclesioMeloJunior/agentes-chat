import { AgentsScreen } from "@/features/agents/AgentsScreen";
import { useTabRootShown } from "@/features/launch/tab-root";

/** Agentes. Drawn once shown or once the app has launched (`useTabRootShown`). */
export default function AgentsTab() {
  return useTabRootShown() ? <AgentsScreen /> : null;
}
