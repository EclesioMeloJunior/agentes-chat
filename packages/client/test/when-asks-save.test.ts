import { describe, expect, test } from "bun:test";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import type { Agent, ApiClient, ApprovalsLevel, OrgSettings, WhenAsksChange } from "../src/index";
import { changeWhenAsksMutation, keys, undoWhenAsksMutation } from "../src/index";
import type { LevelsBefore } from "../src/lib/approvals-level";

const agent = (id: string, approvalsLevel: ApprovalsLevel, approvalsLevelOwn: boolean) =>
  ({ id, name: id, approvalsLevel, approvalsLevelOwn, canManage: true }) as unknown as Agent;

/**
 * A server that saves levels as ours does (an agent's own choice, or the workspace's copied onto every agent that
 * follows it), and lists that nothing reads again: no screen watches them here, so they hold only what was written.
 */
function setup(agents: Agent[], workspace: ApprovalsLevel) {
  const server = { workspace, agents: new Map(agents.map((a) => [a.id, { ...a }])) };
  const api = {
    agents: {
      list: async () => [...server.agents.values()],
      update: async (_org: string, id: string, input: { approvalsLevel?: ApprovalsLevel | null }) => {
        const was = server.agents.get(id);
        if (!was) throw new Error(`no agent ${id}`);
        const own = input.approvalsLevel != null;
        const saved = { ...was, approvalsLevel: input.approvalsLevel ?? server.workspace, approvalsLevelOwn: own };
        server.agents.set(id, saved);
        return saved;
      },
    },
    orgs: {
      settings: async () => ({ approvalsLevel: server.workspace }),
      setApprovalsLevel: async (_org: string, input: { level: ApprovalsLevel; everyAgent?: boolean }) => {
        server.workspace = input.level;
        for (const [id, a] of server.agents)
          if (input.everyAgent || a.approvalsLevelOwn === false)
            server.agents.set(id, { ...a, approvalsLevel: input.level, approvalsLevelOwn: false });
        return { level: input.level, ownAgents: 0 };
      },
    },
  } as unknown as ApiClient;
  const qc = new QueryClient();
  qc.setQueryData(keys.agents("o1"), agents);
  qc.setQueryData(keys.settings("o1"), { approvalsLevel: workspace } as unknown as OrgSettings);
  return {
    change: (input: WhenAsksChange) => new MutationObserver(qc, changeWhenAsksMutation(api, qc, "o1")).mutate(input),
    undo: (input: { before: LevelsBefore; everyAgent?: boolean }) =>
      new MutationObserver(qc, undoWhenAsksMutation(api, qc, "o1")).mutate(input),
    shown: () =>
      qc
        .getQueryData<Agent[]>(keys.agents("o1"))
        ?.map((a) => [a.id, a.approvalsLevel, a.approvalsLevelOwn ? "own" : "workspace"]),
    workspace: () => qc.getQueryData<OrgSettings>(keys.settings("o1"))?.approvalsLevel,
  };
}

describe("a change of when an agent asks shows the saved choice from the save on", () => {
  test("one agent's own choice is in the list when the save ends, before the list is read again", async () => {
    const s = setup([agent("ada", "risky", false), agent("bia", "risky", false)], "risky");
    await s.change({ agentId: "ada", level: "never" });
    // Read again only later: until then a row showing Ada's level went back to "risky" right after the save.
    expect(s.shown()).toEqual([
      ["ada", "never", "own"],
      ["bia", "risky", "workspace"],
    ]);
    expect(s.workspace()).toBe("risky");
  });

  test("for every agent: each one follows the workspace's new level at once, and Undo puts back each choice", async () => {
    const s = setup([agent("ada", "always", true), agent("bia", "risky", false)], "risky");
    const before = await s.change({ agentId: "ada", level: "never", everyAgent: true });
    expect(s.shown()).toEqual([
      ["ada", "never", "workspace"],
      ["bia", "never", "workspace"],
    ]);
    expect(s.workspace()).toBe("never");
    // Undo: the workspace's level and Ada's own choice come back at once, as the server saved them.
    await s.undo({ before, everyAgent: true });
    expect(s.shown()).toEqual([
      ["ada", "always", "own"],
      ["bia", "risky", "workspace"],
    ]);
    expect(s.workspace()).toBe("risky");
  });

  test("Undo after one agent's choice: it follows the workspace again, at the workspace's level", async () => {
    const s = setup([agent("ada", "always", false), agent("bia", "risky", true)], "always");
    const before = await s.change({ agentId: "ada", level: "never" });
    expect(s.shown()?.[0]).toEqual(["ada", "never", "own"]);
    await s.undo({ before });
    expect(s.shown()).toEqual([
      ["ada", "always", "workspace"],
      ["bia", "risky", "own"],
    ]);
  });
});
