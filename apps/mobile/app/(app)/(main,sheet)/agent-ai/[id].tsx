import { useLocalSearchParams } from "expo-router";
import { AgentAiScreen } from "@/features/ai/AgentAiScreen";

/**
 * An agent's AI ("Thinks with" on its profile): the account it thinks with, its plan's usage, who it replies to. Opened
 * by a notice (`brain-flow.ts`): `from`, the message answered once the agent can think; `adding=1`, an account being
 * added over it, said under its list once it is there.
 */
export default function AgentAiRoute() {
  const { id, from, adding } = useLocalSearchParams<{ id: string; from?: string; adding?: string }>();
  return <AgentAiScreen agentId={id ?? ""} {...(from ? { from } : {})} adding={adding === "1"} />;
}
