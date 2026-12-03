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

/** Ada answers only her owner (João); I am Walter. */
const onlyOwner = () => {
  const state = seedState();
  const ada = state.agents.find((a) => a.id === ADA_ID);
  if (ada) ada.audience = { mode: "owner", userIds: [] };
  return state;
};

const go = async (state: ReturnType<typeof seedState>) => {
  await renderApp(`/org/${ORG_ID}/c/${ENG_ID}`, { api: createFakeApi(state) });
  await settle(8);
  return state;
};

const row = (id: string) => document.querySelector(`[data-message-id="${id}"]`) as HTMLElement;

describe("asking to talk to an agent that doesn't answer you", () => {
  test("under my message: why, and Pedir para falar sends the ask to her owner", async () => {
    const state = onlyOwner();
    state.messages.push({
      id: "m-mine",
      channelId: ENG_ID,
      threadId: null,
      author: { type: "person", id: state.me?.user.id ?? "" },
      body: "@ada revisa o rascunho do contrato?",
      mentionedAgentIds: [ADA_ID],
      agentRunId: null,
      createdAt: new Date().toISOString(),
    });
    await go(state);
    const mine = row("m-mine");
    expect(mine.textContent).toContain("Ada ainda não responde a você.");
    await click(within(mine).getByRole("button", { name: "Pedir para falar" }));
    await settle(4);
    expect(state.calls.some((c) => c.method === "notifications.askToTalk")).toBe(true);
    expect(row("m-mine").textContent).toContain("Pedido enviado a João. Ada responde aqui se for liberado.");
    expect(within(row("m-mine")).queryByRole("button", { name: "Pedir para falar" })).toBeNull();
  });

  test("who looks after her decides in place; nobody else sees the card", async () => {
    const state = seedState();
    state.messages.push({
      id: "m-theirs",
      channelId: ENG_ID,
      threadId: null,
      author: { type: "person", id: "u-joao" },
      body: "@ada consegue olhar?",
      mentionedAgentIds: [ADA_ID],
      agentRunId: null,
      createdAt: new Date().toISOString(),
    });
    state.talkAsks = [
      {
        id: "ask-1",
        agentId: ADA_ID,
        channelId: ENG_ID,
        messageId: "m-theirs",
        requesterUserId: "u-joao",
        status: "pending",
        decidedByUserId: null,
        sentTo: [],
        canDecide: true,
        createdAt: new Date().toISOString(),
      },
    ];
    await go(state);
    const theirs = row("m-theirs");
    expect(theirs.textContent).toContain("João quer falar com Ada");
    expect(theirs.textContent).toContain("Só quem cuida de Ada vê isto");
    await click(within(theirs).getByRole("button", { name: "Responder esta vez" }));
    await settle(4);
    expect(state.calls.find((c) => c.method === "notifications.decideTalkAsk")?.args).toEqual([
      ORG_ID,
      "ask-1",
      "once",
    ]);
    expect(row("m-theirs").textContent).not.toContain("João quer falar com Ada");
  });

  test("the composer says it before sending", async () => {
    await go(onlyOwner());
    const box = screen().getByRole("combobox", { name: /Mensagem para/ }) as HTMLTextAreaElement;
    await typeIn(box, "@ada oi");
    expect(document.body.textContent).toContain(
      "Ada ainda não responde a você. Depois de enviar, você pode pedir para falar.",
    );
    await typeIn(box, "oi");
    expect(document.body.textContent).not.toContain("Depois de enviar, você pode pedir para falar.");
  });
});
