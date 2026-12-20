import { createContext, useContext } from "react";
import type { AgentPanelOpener } from "@/components/agent-panel-context";

/**
 * The agent panel over a page that has no conversation's (`AgentBrainPanelHost`): where a no-AI notice's "Who thinks"
 * opens there. Null outside the workspace shell.
 */
export const AgentBrainPanelContext = createContext<AgentPanelOpener | null>(null);

export const useAgentBrainPanel = () => useContext(AgentBrainPanelContext);
