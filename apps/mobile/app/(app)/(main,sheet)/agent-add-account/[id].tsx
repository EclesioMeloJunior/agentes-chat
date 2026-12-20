import { useLocalSearchParams } from "expo-router";
import { AgentAddAccountScreen } from "@/features/ai/AgentAddAccountScreen";

/**
 * "Add account" for an agent, pushed from the end of its AI's account list or under a notice's step (`brain-flow.ts`):
 * `from`, the message that notice came from, handed on to the step a row opens.
 */
export default function AgentAddAccountRoute() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  return <AgentAddAccountScreen agentId={id ?? ""} {...(from ? { from } : {})} />;
}
