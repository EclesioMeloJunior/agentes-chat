import { expect, test } from "bun:test";
import {
  codingAcknowledged,
  codingProgressText,
  codingTaskView,
  codingThreadLink,
  codingUpdateLabel,
  openConversationThreads,
} from "@agenteschat/client";
import { createFakeApi, ORG_ID, seedState } from "../../web/test/fake-api";
import { SHOTS } from "../pictures/screens";
import { DM_ADA_ID, WORLDS } from "../pictures/worlds";
import { rowWordsOf } from "../src/features/chat/row-text";
import {
  CODING_HREF,
  CODING_NEW_HREF,
  CODING_WHERE_HREF,
  codingEntry,
  codingRoot,
  openThreadLine,
} from "../src/features/coding/logic";
import { chatEndHref } from "../src/features/links/logic";
import { translator } from "./features/fixtures";

test("the Code page has a first visit, a session list and a project picker", async () => {
  const paths = (name: string) => SHOTS.filter((shot) => shot.world === name).map((shot) => shot.path);
  for (const name of ["first-day", "work"]) {
    expect(paths(name)).toContain(CODING_HREF);
    expect(paths(name)).toContain(CODING_NEW_HREF);
    const world = WORLDS[name];
    if (!world) throw new Error("Missing Code world");
    const seed = seedState();
    const api = createFakeApi(world.state?.(seed) ?? seed);
    world.prepare?.(api);
    const sessions = await api.code.list(ORG_ID);
    const { agents } = await api.code.start(ORG_ID);
    if (name === "first-day") {
      expect(sessions).toHaveLength(0);
      expect(agents).toHaveLength(0);
    } else {
      expect(sessions).toHaveLength(1);
      expect(agents[0]?.repos).toContain(sessions[0]?.repo);
    }
  }
  expect(paths("forms")).toContain(CODING_WHERE_HREF);
});

async function codingShots(name: string) {
  const world = WORLDS[name];
  if (!world?.made) throw new Error("Missing coding thread shots");
  const paths = SHOTS.filter((shot) => shot.world === name).map((shot) => shot.path);
  const seed = seedState();
  const api = createFakeApi(world.state?.(seed) ?? seed);
  await world.made(api);
  const tasks = await api.code.conversationTasks(ORG_ID, DM_ADA_ID);
  return { api, paths, tasks };
}

test("the parallel coding shots open the same DM and each thread resolves to its own session", async () => {
  const { api, paths, tasks } = await codingShots("coding-threads");
  expect(paths).toContain(`/chat/${DM_ADA_ID}`);
  expect(paths).toContain(`/chat/${DM_ADA_ID}?thread=coding`);
  expect(tasks).toHaveLength(2);
  expect(new Set(tasks.map((task) => task.threadId)).size).toBe(2);
  const t = await translator("pt-BR");
  const page = await api.threads.list(ORG_ID, { channelId: DM_ADA_ID, tab: "all", limit: 100 });
  const rows = openConversationThreads(page.threads, tasks, DM_ADA_ID);
  for (const { id, threadId, title } of tasks) {
    if (!threadId) throw new Error("The demo session needs a thread");
    const row = rows.find((item) => item.id === threadId);
    if (!row) throw new Error("Missing open thread");
    expect(row.task?.id).toBe(id);
    const thread = await api.threads.get(ORG_ID, threadId);
    expect(thread).toMatchObject({ channelKind: "dm", channelId: DM_ADA_ID, title, state: "open" });
    const messages = await api.chat.messages(ORG_ID, DM_ADA_ID, { threadId });
    expect(codingRoot(messages, DM_ADA_ID, threadId)).toMatchObject({ id, threadId });
    const task = await api.code.task(ORG_ID, id);
    const root = messages.find((message) => message.id === threadId);
    if (!root) throw new Error("Missing acknowledgement");
    expect(codingAcknowledged(root)).toBeTrue();
    expect(rowWordsOf(root, t, "pt-BR", false).body).toBe(root.body);
    expect(root.body).not.toBe(task.text);
    expect(codingThreadLink(task, false)).toBe("coding.followThread");
    // The first update is already a reply. The second session has no replies yet.
    expect(codingProgressText(task, messages)).toBe(threadId === "coding" ? null : task.text);
    expect(task.threadId).toBe(threadId);
    expect(openThreadLine(t, row)).toMatchObject({ label: title, provider: task.provider });
    if (threadId === "coding") expect(task.branch).toBeNull();
  }
});

test("the T3 Code question stays in its thread and the Orca review has Git data available on request", async () => {
  const question = await codingShots("coding-question");
  expect(question.paths).toContain(`/chat/${DM_ADA_ID}`);
  expect(question.tasks[0]).toMatchObject({ provider: "t3", state: "waiting" });
  const waiting = question.tasks[0];
  if (!waiting?.threadId) throw new Error("Missing conversation");
  const pending = await question.api.code.task(ORG_ID, waiting.id);
  expect(codingEntry(pending, true, false).action).toBe("question.answer");
  expect(codingThreadLink(pending, false)).toBe("threads.view.composer");
  expect(codingThreadLink(pending, true)).toBe("coding.openThread");
  expect(codingThreadLink(undefined, false)).toBe("coding.openThread");
  const chat = await question.api.chat.messages(ORG_ID, DM_ADA_ID, {});
  const root = chat.find((message) => message.id === waiting.threadId);
  expect(root && codingAcknowledged(root)).toBeTrue();
  expect(chat.filter((m) => !m.threadId).some((m) => m.body === pending.text)).toBeFalse();
  expect(question.paths).toContain(chatEndHref(DM_ADA_ID, waiting.threadId));
  const conversation = await question.api.chat.messages(ORG_ID, DM_ADA_ID, { threadId: waiting.threadId });
  const relay = conversation.find((message) => codingUpdateLabel(message) !== null);
  expect(relay?.author).toEqual({ type: "agent", id: waiting.agentId });
  expect(relay?.body).toBe(pending.text);
  expect(relay && codingUpdateLabel(relay)).toBe("T3 Code");
  const review = await codingShots("coding-review");
  const session = review.tasks[0];
  if (!session?.threadId) throw new Error("The Orca session needs a thread");
  expect(review.paths).toContain(`/chat/${DM_ADA_ID}?thread=${session.threadId}`);
  const task = await review.api.code.task(ORG_ID, session.id);
  const replies = await review.api.chat.messages(ORG_ID, DM_ADA_ID, { threadId: session.threadId });
  const byAgent = replies.filter((message) => message.threadId && message.author.id === session.agentId);
  expect(byAgent.map((message) => codingUpdateLabel(message))).toEqual(["Orca", null, "Orca"]);
  expect(task).toMatchObject({ provider: "orca", prState: "open", ci: "passed", threadId: session.threadId });
  expect(codingThreadLink(task, false)).toBe("coding.viewResult");
  expect(codingTaskView(task)).toMatchObject({ url: null, prUrl: task.prUrl, canStop: false });
  const offline = { ...task, state: "disconnected" as const, canControl: true };
  expect(codingTaskView(offline).refresh).toBeTrue();
  expect(codingTaskView(offline, true)).toMatchObject({ refresh: false, canStop: false });
  expect(codingTaskView({ ...offline, canControl: false })).toMatchObject({ refresh: false, canStop: false });
  expect(task.branch).toBeTruthy();
  expect(task.changes?.additions).toBeGreaterThan(0);
});
