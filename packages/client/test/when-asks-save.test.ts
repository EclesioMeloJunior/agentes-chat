import { describe, expect, test } from "bun:test";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import type { Agent, ApiClient, Approval, ApprovalsLevel, OrgSettings, WhenAsksChange } from "../src/index";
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
    qc,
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

describe("a change of when an agent asks moves what its waiting requests offer (ADR 0273 addendum of 2026-12-16)", () => {
  const kind = { tool: "mailer_send_email", actions: [] };
  const request = (id: string, agentId: string, approveAlwaysOff: Approval["approveAlwaysOff"] = null) =>
    ({ id, agentId, status: "pending", canDecide: true, approveAlways: kind, approveAlwaysOff }) as unknown as Approval;
  const offs = (qc: QueryClient, key: readonly unknown[]) =>
    (qc.getQueryData<Approval[]>(key) ?? []).map((a) => [a.id, a.approveAlwaysOff ?? null]);

  test("set to always ask from a card's ⋯: its cards show Aprovar sempre faint at once, and read again", async () => {
    const s = setup([agent("mila", "risky", false), agent("theo", "risky", false)], "risky");
    const card = [...keys.approvals("o1"), "card", "m1"];
    s.qc.setQueryData(keys.approvals("o1"), [
      request("a1", "mila"),
      request("a2", "theo"),
      request("a3", "mila", "cover"),
    ]);
    s.qc.setQueryData(card, [request("a1", "mila")]);
    s.qc.setQueryData(keys.approval("o1", "a1"), request("a1", "mila"));
    const before = await s.change({ agentId: "mila", level: "always" });
    // Hers only, and a reason the server says first stays.
    expect(offs(s.qc, keys.approvals("o1"))).toEqual([
      ["a1", "level"],
      ["a2", null],
      ["a3", "cover"],
    ]);
    expect(offs(s.qc, card)).toEqual([["a1", "level"]]);
    expect(s.qc.getQueryData<Approval>(keys.approval("o1", "a1"))?.approveAlwaysOff).toBe("level");
    // The server's own reasons are read again.
    expect(s.qc.getQueryState(keys.approvals("o1"))?.isInvalidated).toBe(true);
    // Undo: offered again at once.
    await s.undo({ before });
    expect(offs(s.qc, keys.approvals("o1"))).toEqual([
      ["a1", null],
      ["a2", null],
      ["a3", "cover"],
    ]);
  });
});
