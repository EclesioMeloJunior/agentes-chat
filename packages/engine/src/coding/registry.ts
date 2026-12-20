import type { AgentScope } from "@agenteschat/adapters";
import { type CodingAppId, codingAppIds, type codingApps } from "@agenteschat/providers/coding";
import type { ToolAccess } from "../connectors/custom";
import { ForbiddenError } from "../errors";
import type { MachineCaller } from "../machine-hub";
import { orcaProvider } from "./orca";
import { importActions, type ProjectImport } from "./project-import";
import type { CodingMcpCall, CodingProvider, McpCodingAdapter } from "./provider";
import { t3Adapter } from "./t3";

interface ComputerCodingAdapter {
  target: "computer";
  create: (hub: MachineCaller, machineId: string, agent: AgentScope) => CodingProvider;
}

/** Each public app must have a server implementation for exactly the transport it advertises. */
export const codingAdapters: {
  [Id in CodingAppId]: Extract<McpCodingAdapter | ComputerCodingAdapter, { target: (typeof codingApps)[Id]["target"] }>;
} = {
  t3: t3Adapter,
  orca: { target: "computer", create: orcaProvider },
};

/** Discovery is a hint. Verify every required tool again when the agent actually uses a connection. */
export const codingLaunchTools = codingAppIds.flatMap((provider) => {
  const adapter = codingAdapters[provider];
  return adapter.target === "mcp" ? [{ provider, name: adapter.actions.start }] : [];
});

export function bindCodingMcp(
  adapter: McpCodingAdapter,
  label: string,
  allowed: (name: string) => { access: ToolAccess; asks: boolean } | null,
  call: CodingMcpCall,
) {
  const { actions, question } = adapter;
  for (const [op, name] of Object.entries(actions)) {
    const grant = allowed(name);
    const read = op === "projects" || op === "read";
    if (!grant || (read ? grant.access !== "read" || grant.asks : grant.access === "read"))
      throw new ForbiddenError(`Check the agent's access to ${name} in the ${label} connector`);
  }
  const pending = question && allowed(question.name);
  // An optional import is never needed to list projects or work on one. A clone without permission to
  // register would leave a checkout behind, so only offer it together with registration.
  const writable = (name: string) => {
    const grant = allowed(name);
    return grant?.access === "write" || grant?.access === "approval" ? grant : null;
  };
  const create = adapter === t3Adapter ? writable(importActions[0]) : null;
  const clone = create && writable(importActions[1]);
  const projectImport: ProjectImport | undefined = create
    ? {
        canClone: !!clone,
        asks: (cloning) => create.asks || (cloning && !!clone?.asks),
        call: (name, args) => {
          if (name !== importActions[0] && !(clone && name === importActions[1])) throw new ForbiddenError();
          return call(name, args);
        },
      }
    : undefined;
  return {
    projectImport,
    asks: (op: "start" | "send" | "stop") => !!allowed(actions[op])?.asks || (op === "send" && !!pending?.asks),
    provider: adapter.create(async (name, args) => {
      if (question && name === question.name) {
        if (!pending || pending.access === "read" || (pending.asks && !question.isReply(args)))
          throw new ForbiddenError();
      } else if (!Object.values(actions).includes(name)) throw new ForbiddenError();
      return call(name, args);
    }),
  };
}
