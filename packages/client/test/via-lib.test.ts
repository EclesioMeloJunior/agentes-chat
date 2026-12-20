import { describe, expect, test } from "bun:test";
import type { TFunction } from "i18next";
import type { Message } from "../src/index";
import { latestText } from "../src/lib/message-body";
import { buildTimeline } from "../src/lib/timeline";
import { askedBy } from "../src/lib/via";

describe("askedBy", () => {
  test("the person behind an agent's send_dm or post_message", () => {
    expect(askedBy({ agentDm: { fromChannelId: "c1", byUserId: "u1" } })).toBe("u1");
    expect(askedBy({ postedFrom: { fromChannelId: "c1", byUserId: "u2" } })).toBe("u2");
  });

  test("no one when the server named no one", () => {
    expect(askedBy(null)).toBeNull();
    expect(askedBy({})).toBeNull();
    expect(askedBy({ agentDm: { fromChannelId: "c1" } })).toBeNull();
    expect(askedBy({ postedFrom: { byUserId: 3 } })).toBeNull();
    expect(askedBy({ agentDm: "u1" })).toBeNull();
  });
});

test("a message sent for someone keeps its header right after the agent's own reply, and so do its next own words", () => {
  const lodi = { type: "agent" as const, id: "lodi" };
  const msg = (id: string, minute: number, meta?: Record<string, unknown>): Message => ({
    id,
    channelId: "c",
    threadId: null,
    author: lodi,
    body: id,
    mentionedAgentIds: [],
    agentRunId: null,
    createdAt: new Date(Date.UTC(2026, 9, 14, 10, minute)).toISOString(),
    ...(meta ? { meta } : {}),
  });
  const sent = { agentDm: { fromChannelId: "c0", byUserId: "u-other" } };
  const items = buildTimeline([msg("own", 0), msg("sent", 1, sent), msg("own2", 2), msg("own3", 3)], [], []);
  expect(items.flatMap((i) => (i.kind === "message" ? [[i.message.id, i.grouped]] : []))).toEqual([
    ["own", false],
    ["sent", false],
    ["own2", false],
    ["own3", true],
  ]);
});

test("the inbox's snippet of an agent's DM sent for someone says for whom", () => {
  const t = ((key: string, v?: { person?: string }) => `${key}(${v?.person})`) as unknown as TFunction;
  expect(latestText(t, { text: "oi", onBehalfOf: "Ana" })).toBe("chat.notice.askedBy(Ana): oi");
  expect(latestText(t, { text: "oi" })).toBe("oi");
});
