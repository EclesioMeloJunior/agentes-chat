import { expect, test } from "bun:test";
import type { TFunction } from "i18next";
import {
  ownerInput,
  ownerSaid,
  ownersBack,
  sameSetups,
  sectorsBefore,
  sectorToStart,
  setupsBefore,
  setupsOutcome,
  undoToasts,
} from "../src/lib/agents-bulk";

test("sectors before: each agent's sector and place, lowest places first so each lands where it was", () => {
  const groups = [
    { id: "g1", name: "Vendas", agentIds: ["a", "b", "c"] },
    { id: "g2", name: "Suporte", agentIds: ["d"] },
  ];
  expect(sectorsBefore(groups, ["c", "e", "a", "d"])).toEqual([
    { agentId: "e", groupId: null },
    { agentId: "a", groupId: "g1", index: 0 },
    { agentId: "d", groupId: "g2", index: 0 },
    { agentId: "c", groupId: "g1", index: 2 },
  ]);
});

test("Mudar setor starts on the sector the picked agents share, none included; else on the first", () => {
  const groups = [
    { id: "g1", name: "Vendas", agentIds: ["a", "b"] },
    { id: "g2", name: "Suporte", agentIds: ["d"] },
  ];
  expect(sectorToStart(groups, ["d"], "none")).toBe("g2");
  expect(sectorToStart(groups, ["a", "b"], "none")).toBe("g1");
  expect(sectorToStart(groups, ["e"], "none")).toBe("none");
  expect(sectorToStart(groups, ["a", "d"], "none")).toBe("g1");
  expect(sectorToStart([], ["e"], "none")).toBe("none");
});

test("Desfazer after Mudar IA: only the applied agents, one call per setup they go back to", () => {
  const api = { brain: "model" as const, model: "auto", key: null };
  const plan = { brain: "claude_code" as const, model: null, machineId: "m1", account: "x" };
  const back = setupsBefore([
    { agentId: "a", status: "applied", before: api },
    { agentId: "b", status: "same" },
    { agentId: "c", status: "applied", before: plan },
    { agentId: "d", status: "applied", before: { ...api } },
    { agentId: "e", status: "skipped", reason: "not_allowed" },
    // Only its Autonomia changed: it goes back too.
    {
      agentId: "f",
      status: "same",
      autonomy: { from: "always", to: "never" },
      before: { ...api, autonomy: "always" },
    },
  ]);
  expect(sameSetups(back)).toEqual([
    { setup: api, agentIds: ["a", "d"] },
    { setup: plan, agentIds: ["c"] },
    { setup: { ...api, autonomy: "always" }, agentIds: ["f"] },
  ]);
});

test("an owner goes as a role or as a person (nobody: null), never both", () => {
  expect(ownerInput({ agentId: "a", ownerUserId: null, ownerRoleId: "r1" })).toEqual({ ownerRoleId: "r1" });
  expect(ownerInput({ agentId: "a", ownerUserId: "u1", ownerRoleId: null })).toEqual({ ownerUserId: "u1" });
  expect(ownerInput({ agentId: "a", ownerUserId: null, ownerRoleId: null })).toEqual({ ownerUserId: null });
});

test("Desfazer after Mudar IA: one whose Autonomia came back but not its AI is partly back, not failed", () => {
  const out = setupsOutcome(
    ["a", "b", "c", "d"],
    [
      { agentId: "a", status: "applied" },
      { agentId: "b", status: "skipped", reason: "account_owner", autonomy: { from: "never", to: "always" } },
      { agentId: "c", status: "skipped", reason: "account_owner" },
      // "d": its call failed.
    ],
    false,
  );
  expect(out).toEqual({ done: ["a"], partial: ["b"], failed: ["c", "d"] });
});

test("Desfazer: one that took its setup but isn't back in every part (whom it answers, its account) is partly back", () => {
  const out = setupsOutcome(
    ["a", "b", "c"],
    [
      { agentId: "a", status: "applied", differs: true },
      { agentId: "b", status: "applied", keeps: { account: "GLM Coding" }, differs: true },
      { agentId: "c", status: "same", differs: true },
    ],
    false,
  );
  expect(out).toEqual({ done: [], partial: ["a", "b"], failed: ["c"] });
});

test("Desfazer after a new owner: the owner back, then the AI it moved; an AI that can't come back is partly back", () => {
  const plan = { brain: "claude_code" as const, model: null, machineId: "m1", account: "x" };
  const before = [
    { agentId: "a", ownerUserId: "u1", ownerRoleId: null },
    { agentId: "b", ownerUserId: "u2", ownerRoleId: null },
    { agentId: "c", ownerUserId: "u1", ownerRoleId: null },
  ];
  expect(ownersBack(before, { done: ["a", "b"], failed: ["c"], aiMoved: [{ agentId: "b", setup: plan }] })).toEqual({
    type: "owner",
    changes: before.slice(0, 2),
    setups: [{ agentId: "b", setup: plan }],
  });
  expect(setupsOutcome(["b"], [{ agentId: "b", status: "skipped", reason: "account_owner" }], true)).toEqual({
    done: [],
    partial: ["b"],
    failed: [],
  });
});

test("a new owner's toast names the agents it sent to the API", () => {
  const t = ((key: string, o: { names: string; owner?: string }) => `${key}:${o.owner ?? ""}:${o.names}`) as TFunction;
  const names = (ids: string[]) => ids.join("+");
  expect(ownerSaid(t, { done: ["a", "b"], failed: [] }, "Ana", names)).toBe("team.list.bulk.ownerSet:Ana:a+b");
  expect(ownerSaid(t, { done: ["a", "b"], failed: [], onApi: ["b"] }, null, names)).toBe(
    "team.list.bulk.ownerNone::a+b team.list.bulk.onApi::b",
  );
});

test("Desfazer's toasts: everyone back in one; else the ones back too, beside the ones that didn't come back", () => {
  expect(undoToasts({ done: ["a", "b"], failed: [] })).toEqual([{ key: "undone", ids: ["a", "b"] }]);
  const error = new Error("refused");
  expect(undoToasts({ done: ["a"], failed: ["b"], partial: ["c"], error })).toEqual([
    { key: "undoneSome", ids: ["a"] },
    { key: "undoFailed", ids: ["b"], error },
    { key: "undoPartial", ids: ["c"] },
  ]);
  expect(undoToasts({ done: [], failed: [], partial: ["c"] })).toEqual([{ key: "undoPartial", ids: ["c"] }]);
});
