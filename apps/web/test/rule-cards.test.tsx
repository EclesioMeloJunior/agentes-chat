import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { Message, Proposal } from "@agenteschat/client";
import { act, cleanup, fireEvent, within } from "@testing-library/react";
import {
  ADA_ID,
  ATLAS_ID,
  createFakeApi,
  type FakeState,
  LODI_ID,
  NOW,
  ORG_ID,
  seedDm,
  seedState,
  withRightHand,
} from "./fake-api";
import { renderApp, screen, settle } from "./render";

/** The right hand's rule cards: a rule for every agent, and instructions that disagree. Nothing applies before a pick. */

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const DM = `dm-${LODI_ID}`;

const row = (id: string, over: Partial<Proposal> = {}): Proposal => ({
  id,
  agentId: "",
  proposedByAgentId: LODI_ID,
  target: { type: "org_context" },
  requestedBy: null,
  askedAt: null,
  undoActionId: null,
  title: "Workspace context",
  why: "",
  evidence: [],
  before: "",
  after: "",
  status: "pending",
  stale: false,
  canDecide: true,
  decider: { type: "admins" },
  createdAt: NOW.toISOString(),
  decidedBy: null,
  decidedByAgent: null,
  review: null,
  reviewed: false,
  undoable: false,
  undoneBy: null,
  undoneAt: null,
  decidedAt: null,
  ...over,
});

const withCard = (state: FakeState, rows: Proposal[], card: Record<string, unknown>, body: string) => {
  withRightHand(state);
  seedDm(state, { type: "agent", id: LODI_ID });
  state.proposals.push(...rows);
  const message: Message = {
    id: "m-rule",
    channelId: DM,
    threadId: null,
    author: { type: "agent", id: LODI_ID },
    body,
    mentionedAgentIds: [],
    agentRunId: null,
    meta: { actionCard: { kind: "rule_choice", forUserId: "u-walter", ...card } },
    createdAt: new Date(Date.now() - 60_000).toISOString(),
  };
  state.messages.push(message);
  return state;
};

const spread = {
  proposalIds: ["r1"],
  choices: [
    { key: "all", accept: ["r1"] },
    { key: "just", accept: [], agentIds: [ADA_ID] },
  ],
};

const go = async (state: FakeState) => {
  const r = await renderApp(`/org/${ORG_ID}/dm/agent/${LODI_ID}`, { api: createFakeApi(state) });
  await settle(8);
  return { ...r, state };
};
const click = async (el: HTMLElement) => {
  await act(async () => fireEvent.click(el));
  await settle(6);
};
const ending = (c: HTMLElement) => c.querySelector(".rq__answer-text")?.firstChild?.textContent;

describe("a rule for every agent", () => {
  test("Aplicar a todos accepts the row as the viewer; Só @ada refuses it", async () => {
    const { state } = await go(withCard(seedState(), [row("r1")], spread, "Vale para todos?"));
    const card = screen().getByRole("group", { name: "Uma regra para todos os agentes" });
    expect(within(card).getByRole("button", { name: "Só @ada" })).toBeTruthy();
    await click(within(card).getByRole("button", { name: "Aplicar a todos" }));
    expect(state.calls.filter((c) => c.method.startsWith("proposals.")).map((c) => [c.method, c.args[1]])).toEqual([
      ["proposals.accept", "r1"],
    ]);
    expect(ending(screen().getByRole("group", { name: "Uma regra para todos os agentes" }))).toBe(
      "Aplicada a todos os agentes",
    );
  });

  test("applied: Desfazer puts it back", async () => {
    const applied = row("r1", { status: "accepted", undoable: true, decidedAt: NOW.toISOString() });
    const { state } = await go(withCard(seedState(), [applied], spread, "Vale para todos?"));
    const card = screen().getByRole("group", { name: "Uma regra para todos os agentes" });
    expect(ending(card)).toBe("Aplicada a todos os agentes");
    await click(within(card).getByRole("button", { name: "Desfazer" }));
    expect(state.calls.find((c) => c.method === "proposals.undo")?.args).toEqual([ORG_ID, "r1"]);
  });
});

describe("instructions that disagree", () => {
  test("each version with who says it, a button per version: picking one accepts its row and refuses the other", async () => {
    const card = {
      proposalIds: ["c1", "c2"],
      choices: [
        { key: "line", accept: ["c2"], agentIds: [ADA_ID], label: "up to 10%", line: "- Discounts up to 10%." },
        { key: "line", accept: ["c1"], agentIds: [ATLAS_ID], label: "up to 15%", line: "- Discounts up to 15%." },
      ],
    };
    const rows = [
      row("c1", { agentId: ADA_ID, target: { type: "agent_instructions", agentId: ADA_ID } }),
      row("c2", { agentId: ATLAS_ID, target: { type: "agent_instructions", agentId: ATLAS_ID } }),
    ];
    const { state } = await go(
      withCard(seedState(), rows, card, "As instruções de @ada e @atlas dizem coisas diferentes."),
    );
    const c = screen().getByRole("group", { name: "Instruções que não batem" });
    expect(c.textContent).toContain("- Discounts up to 10%.");
    expect(c.textContent).toContain("@atlas");
    await click(within(c).getByRole("button", { name: "up to 10%" }));
    expect(state.calls.filter((x) => x.method.startsWith("proposals.")).map((x) => [x.method, x.args[1]])).toEqual([
      ["proposals.accept", "c2"],
      ["proposals.refuse", "c1"],
    ]);
    expect(ending(screen().getByRole("group", { name: "Instruções que não batem" }))).toBe("Escolhida: up to 10%");
  });
});
