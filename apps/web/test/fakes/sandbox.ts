/**
 * Test fake — the agents' computers (`ApiClient.sandbox`). Mirrors `GET/PUT …/sandbox-settings`,
 * `GET …/agents/{id}/computer`, `PUT …/computer/target` and `PUT …/computer/own-mcp`
 * (apps/server/src/routes/app/sandboxes.ts, routes/machines.ts).
 */
import type { AgentOwnMcp, ApiClient, ComputerTarget, SandboxSettings } from "@agenteschat/client";
import { clone, type MockContext } from "./context";
import type { FakeMachines } from "./machines";

export function createFakeSandbox(
  ctx: MockContext,
  log: (method: string, ...args: unknown[]) => void,
  machines?: FakeMachines,
): ApiClient["sandbox"] {
  /** `PUT …/computer/target`: agent → machine id (absent = none). */
  const targets = new Map<string, string>();
  const targetOf = (agentId: string): ComputerTarget => {
    const id = targets.get(agentId);
    const m = id ? machines?.peek(id) : undefined;
    return m ? { kind: "machine", machineId: m.id, name: m.name, online: m.online } : { kind: "none" };
  };
  /** `PUT …/computer/own-mcp`: the agents it is on for. */
  const ownMcpOn = new Set<string>();
  /** As the server's: only whoever connected the agent's computer (another person's is null). */
  const ownMcpOf = async (agentId: string): Promise<AgentOwnMcp | null> => {
    const id = targets.get(agentId);
    const m = id ? machines?.peek(id) : undefined;
    const me = await ctx.lookup.me();
    if (!m || (m.kind ?? "connected") !== "connected" || m.pairedBy?.id !== me?.user.id) return null;
    return { on: ownMcpOn.has(agentId), blocked: null };
  };
  let settings: SandboxSettings = {
    enabled: true,
    execTimeoutSeconds: 120,
    maxTimeoutSeconds: 900,
    requireApproval: false,
  };
  return {
    settings: async () => clone(settings),
    saveSettings: async (orgId, input) => {
      log("sandbox.saveSettings", orgId, input);
      settings = { ...settings, ...input };
      return clone(settings);
    },
    computer: async (_orgId, agentId) => clone({ target: targetOf(agentId), ownMcp: await ownMcpOf(agentId) }),
    setOwnMcp: async (orgId, agentId, change) => {
      log("sandbox.setOwnMcp", orgId, agentId, change);
      const on = typeof change === "boolean" ? change : "on" in change ? change.on : change.servers.length > 0;
      if (on) ownMcpOn.add(agentId);
      else ownMcpOn.delete(agentId);
      return { on, blocked: null };
    },
    setTarget: async (orgId, agentId, machineId) => {
      log("sandbox.setTarget", orgId, agentId, machineId);
      const before = targets.get(agentId);
      if (machineId) targets.set(agentId, machineId);
      else targets.delete(agentId);
      if (machines) {
        const agents = await ctx.lookup.agents(orgId);
        for (const id of new Set([before, machineId].filter((x): x is string => Boolean(x)))) {
          machines.setAgents(
            id,
            agents.filter((a) => targets.get(a.id) === id).map((a) => ({ id: a.id, name: a.name, handle: a.handle })),
          );
        }
      }
      return targetOf(agentId);
    },
  };
}
