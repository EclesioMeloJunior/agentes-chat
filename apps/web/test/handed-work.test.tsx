import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { Issue, Message, WorkView } from "@agenteschat/client";
import { act, cleanup } from "@testing-library/react";
import { ADA_ID, ATLAS_ID, createFakeApi, ENG_ID, ORG_ID, seedState } from "./fake-api";
import { renderApp, settle, showIn } from "./render";

afterEach(() => cleanup());

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

/** Ada handed the October sales report to Atlas; it reports where Walter asked. */
const work = (over: Partial<WorkView> = {}): WorkView => ({
  id: "w-handed",
  agentId: ATLAS_ID,
  channelId: ENG_ID,
  title: "October sales report",
  status: "live",
  state: "working",
  how: "handed",
  anchorMessageId: "note-1",
  threadId: null,
  homeThreadId: null,
  runId: "run-atlas",
  requestedByUserId: "u-walter",
  startedAt: ago(2),
  finishedAt: null,
  nextUpdateAt: ago(-8),
  lastUpdate: null,
  question: null,
  plan: [],
  issue: null,
  resultMessageId: null,
  queuePosition: null,
  pausedUntil: null,
  canceledByUserId: null,
  errorCode: null,
  handedBy: { agentId: ADA_ID, consultationId: "c-1" },
  askerRunId: "run-ada",
  planStep: { current: 3, total: 5 },
  result: null,
  ...over,
});

const message = (id: string, body: string, over: Partial<Message> = {}): Message =>
  ({
    id,
    channelId: ENG_ID,
    threadId: null,
    author: { type: "agent", id: ADA_ID },
    body,
    mentionedAgentIds: [],
    agentRunId: "run-ada",
    createdAt: ago(3),
    ...over,
  }) as Message;

async function chat(view: WorkView | WorkView[], more: Message[] = []) {
  const state = seedState();
  state.messages = state.messages.filter((m) => m.channelId !== ENG_ID);
  state.messages.push(
    message("ask", "Can you get the October sales report ready?", {
      author: { type: "person", id: "u-walter" },
      agentRunId: null,
      createdAt: ago(4),
    }),
  );
  const handedWorks = Array.isArray(view) ? view : [view];
  state.messages.push(message("reply", "I've handed this to Atlas.", { handedWorks }), ...more);
  const r = await renderApp(`/org/${ORG_ID}/c/${ENG_ID}`, { api: createFakeApi(state) });
  await settle(8);
  await showIn(r.services, "en");
  chatRouter = r.router;
  return document.querySelector(".handed-line") as HTMLElement | null;
}
let chatRouter: Awaited<ReturnType<typeof renderApp>>["router"] | null = null;

describe("the handed line under the reply that handed it (F1)", () => {
  test("working: one line, handed to Atlas and the state as a badge, no · chain, View and Stop", async () => {
    const line = await chat(work());
    expect(line?.dataset.tone).toBe("working");
    expect(line?.querySelector(".handed-line__state")?.textContent).toBe("Working");
    expect(line?.querySelector(".handed-line__lead")?.textContent).toBe("Handed to Atlas");
    // Its step and time are in its tip, never a chain of dots on the line.
    expect(line?.textContent).not.toContain("·");
    expect(line?.querySelector(".handed-line__who .ac-avatar")).not.toBeNull();
    // View opens the two agents' talk, as the bar's does.
    expect([...(line?.querySelectorAll(".ac-workline__action") ?? [])].map((b) => b.textContent)).toEqual([
      "View",
      "Stop",
    ]);
    // No task label, no repeated update: the chip above and the messages below say them.
    expect(line?.textContent).not.toContain("Task #");
  });

  test("waiting on the reader: amber, with what it waits for", async () => {
    const asked = { text: "5 people or 12?", messageId: "q-1", requestedForUserId: "u-walter" };
    const line = await chat(work({ state: "waiting_input", question: asked, startedAt: ago(1) }));
    expect(line?.dataset.tone).toBe("waiting");
    expect(line?.querySelector(".handed-line__state")?.textContent).toBe("Waiting for your answer");
    expect(line?.querySelector(".ac-workline__question")).toBeNull();
  });

  test("done: its state, how long it took, and See the result", async () => {
    const done = work({ status: "done", state: null, startedAt: ago(10), finishedAt: ago(0), resultMessageId: "r-1" });
    const line = await chat(done);
    expect(line?.dataset.tone).toBe("done");
    expect(line?.querySelector(".handed-line__state")?.textContent).toBe("Done");
    expect([...(line?.querySelectorAll(".ac-workline__action") ?? [])].map((b) => b.textContent)).toEqual(["View"]);
  });
});

test("handed from a thread: View on a done one opens that thread at the report's copy, never a jump that can't find it", async () => {
  const done = work({
    status: "done",
    state: null,
    finishedAt: ago(0),
    resultMessageId: "r-1",
    threadId: "ask",
    homeThreadId: "ask",
  });
  const copy = message("r-1", "October sales are up 12%.", {
    author: { type: "agent", id: ATLAS_ID },
    threadId: "ask",
  });
  const line = await chat(done, [copy]);
  const see = [...(line?.querySelectorAll<HTMLElement>(".ac-workline__action") ?? [])].find(
    (b) => b.textContent === "View",
  );
  await act(async () => see?.click());
  await settle(6);
  expect(chatRouter?.state.location.search).toMatchObject({ thread: "ask", tm: "r-1" });
  expect(document.body.textContent).not.toContain("That message isn't available");
});

describe("failed hand-offs are said once, on the reply that handed them", () => {
  const failed = (id: string, agentId: string, over: Partial<WorkView> = {}) =>
    work({
      id,
      agentId,
      status: "failed",
      state: null,
      finishedAt: ago(0),
      errorCode: "run.no_ai",
      resultMessageId: `end-${id}`,
      handedBy: { agentId: ADA_ID, consultationId: `c-${id}` },
      ...over,
    });
  const report = (w: WorkView) =>
    message(w.resultMessageId as string, "This background work didn't finish (1 min).", {
      author: { type: "agent", id: w.agentId },
      agentRunId: `run-${w.id}`,
      createdAt: ago(0),
      meta: { bodyCode: "work_end_failed", workEnd: { status: "failed", errorCode: "run.no_ai" } },
    });

  test("two for one reason: one line with the count and why, whose View lists them", async () => {
    const works = [failed("w-1", ATLAS_ID), failed("w-2", ADA_ID)];
    await chat(works, works.map(report));
    const lines = () => [...document.querySelectorAll<HTMLElement>(".handed-line")];
    expect(lines()).toHaveLength(1);
    expect(lines()[0]?.querySelector(".handed-line__group")?.textContent).toBe(
      "2 agents didn't finish: no AI available",
    );
    // Neither helper's own report is drawn again.
    for (const w of works) expect(document.querySelector(`[data-message-id="${w.resultMessageId}"]`)).toBeNull();
    await act(async () => lines()[0]?.querySelector<HTMLElement>(".ac-workline__action")?.click());
    expect(lines()).toHaveLength(3);
  });

  test("one alone: its own line with View, its report not drawn twice", async () => {
    const one = failed("w-1", ATLAS_ID);
    const line = await chat(one, [report(one)]);
    expect(line?.dataset.tone).toBe("failed");
    expect(line?.querySelector(".handed-line__state")?.textContent).toBe("Didn't finish");
    expect(line?.querySelector(".handed-line__why")?.textContent).toBe("no AI available");
    expect([...(line?.querySelectorAll(".ac-workline__action") ?? [])].map((b) => b.textContent)).toEqual(["View"]);
    expect(document.querySelector('[data-message-id="end-w-1"]')).toBeNull();
  });
});

describe("handed tasks on the board (F2)", () => {
  const board = async (change: Partial<Issue>) => {
    const api = createFakeApi(seedState());
    const list = api.issues.list;
    api.issues.list = async (orgId, filters) =>
      (await list(orgId, filters)).map((i, k) => (k === 0 ? { ...i, ...change } : i));
    const r = await renderApp(`/org/${ORG_ID}/issues`, { api });
    await settle(8);
    await showIn(r.services, "en");
    return document.querySelector<HTMLElement>(".ac-factline__fact[data-fact='handed']");
  };

  test("a handed task's card says who handed it, with their face", async () => {
    const fact = await board({ backgroundWork: work() });
    expect(fact?.textContent).toBe("handed by Ada");
    expect(fact?.querySelector(".ac-avatar")).not.toBeNull();
  });

  test("once done, the card carries what came of it", async () => {
    const result = { text: "Draft saved in Drive.", messageId: "r-1" };
    await board({ status: "done", backgroundWork: work({ status: "done", state: null, result }) });
    expect(document.querySelector(".issue-card__result")?.textContent).toBe("Draft saved in Drive.");
  });
});
