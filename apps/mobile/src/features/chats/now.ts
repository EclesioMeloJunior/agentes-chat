import type { WorkItem } from "../agents/logic";
import type { WaitingItem, WaitingKind } from "./waiting";

/**
 * What changed, said on Conversas: the greeting's second line ("Theo terminou
 * “Corrige o login” · 2 trabalhando", each part opens where it happened) and what an agent's row says (it
 * waits on your ok, or what it is doing). Pure: built from what the app already loads (who is working, what
 * waits on you, the conversations and the inbox).
 */

// ── An agent's row ──────────────────────────────────────────────────────────

/** What an agent's DM row says instead of its last message: it waits on you, or what it is doing. */
export type AgentRowState =
  | { kind: "waiting"; wait: WaitingKind; title: string }
  | { kind: "working"; work: WorkItem }
  | { kind: "computer"; computer: string }
  | null;

/**
 * Waiting on you wins (amber, the only waiting color), then waiting for its offline computer, then what it is on: the item in this conversation
 * first, else its first item anywhere (missions come first in `workingNow`). Build once when activity changes so
 * reading a visible DM never scans the workspace and updating one message leaves other agents' states stable.
 */
export function indexAgentRows(
  work: readonly WorkItem[],
  waiting: readonly Pick<WaitingItem, "agentId" | "kind" | "title">[],
  /** Agents waiting for an offline computer (`waitingComputerByAgent`): "Esperando o MacBook Air", never working. */
  offline?: ReadonlyMap<string, { name: string }>,
) {
  const first = new Map<string, AgentRowState>();
  const channels = new Map<string, Map<string, AgentRowState>>();
  for (const { agentId, kind, title } of waiting) {
    if (agentId === null) continue;
    if (!first.has(agentId)) first.set(agentId, { kind: "waiting", wait: kind, title });
  }
  if (offline) {
    for (const [agentId, computer] of offline) {
      if (!first.has(agentId)) first.set(agentId, { kind: "computer", computer: computer.name });
    }
  }
  for (const item of work) {
    const { agentId, channelId } = item;
    const fallback = first.get(agentId);
    // The first item already answers for its own channel and every channel without work.
    // Only agents active in several conversations need a second index.
    if (!fallback) {
      first.set(agentId, { kind: "working", work: item });
      continue;
    }
    if (fallback.kind !== "working" || fallback.work.channelId === channelId) continue;
    let here = channels.get(agentId);
    if (!here) {
      here = new Map();
      channels.set(agentId, here);
    }
    if (!here.has(channelId)) here.set(channelId, { kind: "working", work: item });
  }
  return (agentId: string, channelId: string): AgentRowState =>
    channels.get(agentId)?.get(channelId) ?? first.get(agentId) ?? null;
}
