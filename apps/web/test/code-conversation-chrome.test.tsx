import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { ThreadInfo } from "@agenteschat/client";
import { act, cleanup } from "@testing-library/react";
import { useState } from "react";
import { feedIsland, island } from "@/lib/island";
import { ChannelPage } from "@/pages/ChannelPage";
import { ADA_ID, createFakeApi, ENG_ID, seedState } from "./fake-api";
import { notification } from "./fakes/notifications";
import { renderPage, settle } from "./render";

/*
 * A code session's conversations in the chat (ADR 0215 §11, §16): one mounted behind another's tab (`away`) is not on
 * screen, so it marks nothing read and lets its notices reach the island until it is shown; and a session's
 * conversation, whose range only points at where it came from, shows all its messages, older than its root or not.
 */

afterEach(() => {
  island.clear();
  cleanup();
});

const ROOT = "m-code-root";
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** A conversation's thread in #eng, made from a range of it (`context`): a code session's, or a channel's. */
const threadOf = (kind: ThreadInfo["channelKind"], createdAt = ago(30)): ThreadInfo => ({
  id: ROOT,
  channelId: ENG_ID,
  channelName: "eng",
  channelKind: kind,
  title: "Fix the login form",
  rootText: "Fix the login form",
  rootAuthor: { type: "person", id: "u-walter" },
  state: "open",
  openedByReplyAt: null,
  createdBy: "u-walter",
  closedBy: null,
  closedAt: null,
  archivedBy: null,
  archivedAt: null,
  context: {
    channelId: ENG_ID,
    firstMessageId: "m-1",
    lastMessageId: "m-1",
    excludedMessageIds: [],
    moved: false,
    count: 1,
  },
  replyCount: 2,
  lastActivityAt: ago(1),
  lastMessage: null,
  participants: [],
  working: false,
  needsYou: false,
  suggestedResolved: false,
  canManage: true,
  createdAt,
});

/** #eng with a code session's root and two replies in its thread: one written before the root's time, one after. */
function withSession() {
  const state = seedState();
  state.messages.push(
    {
      id: ROOT,
      channelId: ENG_ID,
      threadId: null,
      author: { type: "person", id: "u-walter" },
      body: "Fix the login form",
      mentionedAgentIds: [],
      agentRunId: null,
      meta: { codeSession: { sessionId: "cs-1", repo: "acme/web", title: "Fix the login form" } },
      createdAt: ago(30),
    },
    {
      id: "m-early",
      channelId: ENG_ID,
      threadId: ROOT,
      author: { type: "agent", id: ADA_ID },
      body: "Reading the form's code first.",
      mentionedAgentIds: [],
      agentRunId: "r-1",
      createdAt: ago(40),
    },
    {
      id: "m-late",
      channelId: ENG_ID,
      threadId: ROOT,
      author: { type: "agent", id: ADA_ID },
      body: "The form saves now.",
      mentionedAgentIds: [],
      agentRunId: "r-2",
      createdAt: ago(1),
    },
  );
  return state;
}

/** The conversation, away or shown as the test says (`show`). */
async function conversation(state: ReturnType<typeof seedState>, thread: ThreadInfo | undefined, away: boolean) {
  const ref: { set: (away: boolean) => void } = { set: () => {} };
  function Harness() {
    const [hidden, setHidden] = useState(away);
    ref.set = setHidden;
    return (
      <ChannelPage channelId={ENG_ID} thread={thread} chrome={{ panel: Boolean(thread), task: true, away: hidden }} />
    );
  }
  const page = await renderPage(<Harness />, { api: createFakeApi(state), org: true });
  await settle(8);
  return {
    ...page,
    show: async () => {
      await act(async () => ref.set(false));
      await settle(6);
    },
  };
}

const called = (state: ReturnType<typeof seedState>, method: string) =>
  state.calls.filter((c) => c.method === method).length;

/** A reply in `threadId` (null: the channel itself) reaches me now: whether it shows on the island. */
async function raisesIsland(id: string, threadId: string | null) {
  await act(async () =>
    feedIsland({
      type: "notification.upserted",
      notification: notification({
        id,
        kind: "agent_reply",
        actors: [{ type: "agent", id: ADA_ID }],
        source: { channelId: ENG_ID, threadId, messageId: `m-${id}` } as never,
        latest: { text: "Done." },
      }),
    }),
  );
  return island.get().items.some((i) => i.n.id === id);
}

describe("a conversation mounted behind another one's tab", () => {
  test("the channel: nothing read and the island free while away; both once shown", async () => {
    const state = withSession();
    const page = await conversation(state, undefined, true);
    expect(called(state, "dms.markRead")).toBe(0);
    expect(await raisesIsland("n-away", null)).toBe(true);
    await page.show();
    expect(called(state, "dms.markRead")).toBeGreaterThan(0);
    expect(await raisesIsland("n-shown", null)).toBe(false);
  });

  test("a thread: its replies aren't read while away; they are once shown", async () => {
    const state = withSession();
    const page = await conversation(state, threadOf("code"), true);
    expect(called(state, "reads.markThreadRead")).toBe(0);
    expect(await raisesIsland("n-away", ROOT)).toBe(true);
    await page.show();
    expect(called(state, "reads.markThreadRead")).toBeGreaterThan(0);
    expect(await raisesIsland("n-shown", ROOT)).toBe(false);
  });

  test("shown from the start, it reads and holds the island at once", async () => {
    const state = withSession();
    await conversation(state, threadOf("code"), false);
    expect(called(state, "reads.markThreadRead")).toBeGreaterThan(0);
    expect(await raisesIsland("n-here", ROOT)).toBe(false);
  });
});

describe("a code session's conversation made from a range", () => {
  const shown = () => [...document.querySelectorAll("[data-message-id]")].map((m) => m.getAttribute("data-message-id"));

  test("shows every message of it, even one older than its root; never the root, which stands for the session", async () => {
    await conversation(withSession(), threadOf("code"), false);
    expect(shown()).toContain("m-early");
    expect(shown()).toContain("m-late");
    expect(shown()).not.toContain(ROOT);
  });

  test("a channel's thread made from a range still leaves out what was written before it", async () => {
    await conversation(withSession(), threadOf("channel"), false);
    expect(shown()).not.toContain("m-early");
    expect(shown()).toContain("m-late");
  });
});
