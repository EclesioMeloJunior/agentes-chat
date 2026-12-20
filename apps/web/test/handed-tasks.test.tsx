import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { AgentAction, Message, WorkView } from "@agenteschat/client";
import { act, cleanup, fireEvent } from "@testing-library/react";
import { ADA_ID, createFakeApi, LODI_ID, ORG_ID, seedDm, seedState, withRightHand } from "./fake-api";
import { renderApp, screen, settle } from "./render";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const DM = `dm-${LODI_ID}`;
const ROOT = "00000000-0000-4000-8000-0000000000f1";
const TASK = "00000000-0000-4000-8000-0000000000f2";

test("Lodi's reply carries the task it handed on as a chip that opens the task's conversation (ADR 0137 §14)", async () => {
  const state = withRightHand(seedState());
  seedDm(state, { type: "agent", id: LODI_ID });
  const created: AgentAction = {
    id: "act-1",
    kind: "issue.created",
    agentId: LODI_ID,
    messageId: "m-handed",
    requestedByUserId: "u-walter",
    target: { type: "issue", id: TASK, number: 131, title: "Campanha de Natal" },
    params: { number: 131, title: "Campanha de Natal", audience: "people" },
    createdAt: new Date().toISOString(),
    undoableUntil: new Date(Date.now() + 300_000).toISOString(),
    undoneAt: null,
    undoneByUserId: null,
    redoneAt: null,
  };
  const reply: Message = {
    id: "m-handed",
    channelId: DM,
    threadId: null,
    author: { type: "agent", id: LODI_ID },
    body: "Passei para a @ada, te aviso quando terminar.",
    mentionedAgentIds: [],
    agentRunId: "r-handed",
    meta: {
      tasks: [
        { issueId: TASK, number: 131, title: "Campanha de Natal", agentId: ADA_ID, channelId: "c-task", rootId: ROOT },
      ],
    },
    actions: [created],
    createdAt: new Date(Date.now() - 60_000).toISOString(),
  };
  state.messages.push(reply);
  const r = await renderApp(`/org/${ORG_ID}/dm/agent/${LODI_ID}`, { api: createFakeApi(state) });
  await settle(8);
  await act(async () => r.sockets.last().open());
  await settle(3);

  const chip = screen().getByRole("link", { name: "Abrir a conversa da tarefa #131, Campanha de Natal" });
  expect(chip.textContent).toContain("#131");
  expect(chip.textContent).toContain("Ada");
  // The task is its chip: no "created the task" receipt under it.
  expect(document.querySelector(".ag-rc")).toBeNull();
  const went: unknown[] = [];
  const stop = r.router.subscribe("onBeforeNavigate", (e) => went.push(e.toLocation.search));
  await act(async () => fireEvent.click(chip));
  await settle(6);
  stop();
  // The conversation opens beside the chat, at the task's thread.
  expect(went).toContainEqual(expect.objectContaining({ thread: ROOT }));
});

describe("a task handed on whose hand-off line is here is that line, never a chip too (ADR 0121, addendum of 2026-11-15)", () => {
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const task = {
    issueId: TASK,
    number: 131,
    title: "Campanha de Natal",
    agentId: ADA_ID,
    channelId: "c-task",
    rootId: ROOT,
  };
  /** Ada at work on task #131, handed over by Lodi's run. */
  const handed = (over: Partial<WorkView> = {}): WorkView => ({
    id: "w-131",
    agentId: ADA_ID,
    channelId: DM,
    title: "Campanha de Natal",
    status: "live",
    state: "working",
    how: "handed",
    anchorMessageId: "note-131",
    threadId: null,
    homeThreadId: null,
    runId: "run-ada",
    requestedByUserId: "u-walter",
    startedAt: ago(2),
    finishedAt: null,
    nextUpdateAt: ago(-8),
    lastUpdate: null,
    question: null,
    plan: [],
    issue: { id: TASK, number: 131 },
    resultMessageId: null,
    queuePosition: null,
    pausedUntil: null,
    canceledByUserId: null,
    errorCode: null,
    handedBy: { agentId: LODI_ID, consultationId: "c-131" },
    askerRunId: "r-handed",
    planStep: null,
    result: null,
    ...over,
  });
  const reply = (id: string, body: string, minutes: number, over: Partial<Message> = {}): Message => ({
    id,
    channelId: DM,
    threadId: null,
    author: { type: "agent", id: LODI_ID },
    body,
    mentionedAgentIds: [],
    agentRunId: "r-handed",
    createdAt: ago(minutes),
    ...over,
  });
  const chip = () => screen().queryByRole("link", { name: "Abrir a conversa da tarefa #131, Campanha de Natal" });

  async function dm(messages: Message[]) {
    const state = withRightHand(seedState());
    seedDm(state, { type: "agent", id: LODI_ID });
    state.messages.push(...messages);
    await renderApp(`/org/${ORG_ID}/dm/agent/${LODI_ID}`, { api: createFakeApi(state) });
    await settle(8);
  }

  test("the reply that handed it draws the line alone", async () => {
    await dm([reply("m-handed", "Passei para a @ada.", 1, { meta: { tasks: [task] }, handedWorks: [handed()] })]);
    expect(document.querySelectorAll(".talk-line")).toHaveLength(1);
    expect(chip()).toBeNull();
  });

  test("its chip on an earlier message of the same run, the line under the last: still the line alone", async () => {
    await dm([
      reply("m-handed", "Passei para a @ada.", 2, { meta: { tasks: [task] } }),
      reply("m-last", "Te aviso quando ela terminar.", 1, { handedWorks: [handed()] }),
    ]);
    expect(document.querySelectorAll(".talk-line")).toHaveLength(1);
    expect(chip()).toBeNull();
  });

  test("a line that follows another task leaves this one its chip", async () => {
    const other = handed({ id: "w-132", issue: { id: "00000000-0000-4000-8000-0000000000f3", number: 132 } });
    await dm([reply("m-handed", "Passei para a @ada.", 1, { meta: { tasks: [task] }, handedWorks: [other] })]);
    expect(document.querySelectorAll(".talk-line")).toHaveLength(1);
    expect(chip()).not.toBeNull();
  });
});
