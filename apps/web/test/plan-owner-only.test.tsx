import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { ADA_ID, createFakeApi, ENG_ID, ORG_ID, seedState } from "./fake-api";
import { renderApp, screen, settle } from "./render";

afterEach(() => cleanup());

const click = (el: Element) => act(async () => fireEvent.click(el));
const typeIn = (el: HTMLTextAreaElement, value: string) =>
  act(async () => {
    fireEvent.change(el, { target: { value, selectionStart: value.length, selectionEnd: value.length } });
  });

const PLAN = "0193abab-0000-4000-8000-00000000c001";

/** Ada answers everyone, but thinks with João's plan, which answers only him; I am Walter. */
const onJoaosPlan = (canOpen: boolean) => {
  const state = seedState();
  const ada = state.agents.find((a) => a.id === ADA_ID);
  if (ada)
    ada.brain = {
      kind: "claude_code",
      model: null,
      planOwnerOnly: { ownerUserId: "u-joao", canOpen, ...(canOpen ? { accountId: PLAN } : {}) },
    };
  return state;
};

const row = (id: string) => document.querySelector(`[data-message-id="${id}"]`) as HTMLElement;
const SAID = "só atende João, pelo plano de João.";

describe("an agent whose plan answers only its owner", () => {
  test("the composer says it before sending, with whom to ask", async () => {
    await renderApp(`/org/${ORG_ID}/c/${ENG_ID}`, { api: createFakeApi(onJoaosPlan(false)) });
    await settle(8);
    const box = screen().getByRole("combobox", { name: /Mensagem para/ }) as HTMLTextAreaElement;
    await typeIn(box, "@ada oi");
    expect(document.body.textContent).toContain(SAID);
    expect(screen().getByRole("button", { name: "Pedir a João" })).toBeTruthy();
    await typeIn(box, "oi");
    expect(document.body.textContent).not.toContain(SAID);
  });

  test("under my message it didn't answer: an admin opens the plan to everyone, confirmed in place", async () => {
    const state = onJoaosPlan(true);
    state.messages.push({
      id: "m-mine",
      channelId: ENG_ID,
      threadId: null,
      author: { type: "person", id: state.me?.user.id ?? "" },
      body: "@ada revisa o rascunho?",
      mentionedAgentIds: [ADA_ID],
      agentRunId: null,
      createdAt: new Date().toISOString(),
      receipts: { seenBy: [ADA_ID], pickedBy: [], handled: [], blocked: [ADA_ID] },
    });
    const api = createFakeApi(state);
    await renderApp(`/org/${ORG_ID}/c/${ENG_ID}`, { api });
    await settle(8);
    const mine = row("m-mine");
    expect(mine.textContent).toContain(SAID);
    expect(within(mine).queryByRole("button", { name: "Pedir para falar" })).toBeNull();
    await click(within(mine).getByRole("button", { name: "Deixar todos usarem" }));
    expect(row("m-mine").textContent).toContain(
      "Os agentes no plano de João vão atender todos que podem falar com eles.",
    );
    expect(state.calls.some((c) => c.method === "machines.setAccountPermissions")).toBe(false);
    await click(within(row("m-mine")).getByRole("button", { name: "Deixar todos usarem" }));
    await settle(4);
    expect(state.calls.find((c) => c.method === "machines.setAccountPermissions")?.args).toEqual([
      ORG_ID,
      PLAN,
      { reply: { mode: "everyone", userIds: [], roleIds: [] } },
    ]);
  });

  test("its DM says so in place of the composer, and Cancelar takes the confirm back", async () => {
    await renderApp(`/org/${ORG_ID}/dm/agent/${ADA_ID}`, { api: createFakeApi(onJoaosPlan(true)) });
    await settle(8);
    const note = screen().getByRole("note");
    expect(note.textContent).toContain(SAID);
    expect(screen().queryByRole("combobox", { name: /Mensagem para/ })).toBeNull();
    await click(within(note).getByRole("button", { name: "Deixar todos usarem" }));
    await click(within(screen().getByRole("note")).getByRole("button", { name: "Cancelar" }));
    expect(screen().getByRole("note").textContent).toContain(SAID);
  });
});
