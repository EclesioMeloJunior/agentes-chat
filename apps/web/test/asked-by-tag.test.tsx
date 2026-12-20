import { afterEach, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { Message } from "@agenteschat/client";
import { cleanup } from "@testing-library/react";
import { ADA_ID, createFakeApi, ENG_ID, ORG_ID, seedState } from "./fake-api";
import { renderApp, settle } from "./render";

afterEach(() => cleanup());

test("an agent's message sent for someone says on whose behalf beside its name; a person's never does", async () => {
  const state = seedState();
  const message = (id: string, meta: Record<string, unknown>, author: Message["author"]) =>
    ({
      id,
      channelId: ENG_ID,
      threadId: null,
      author,
      body: `mensagem ${id}`,
      mentionedAgentIds: [],
      agentRunId: null,
      createdAt: new Date(Date.now() - 60_000).toISOString(),
      meta,
    }) as Message;
  const ada = { type: "agent" as const, id: ADA_ID };
  state.messages = [
    message("m1", { agentDm: { fromChannelId: "c", byUserId: "u-joao" } }, ada),
    message("m2", { postedFrom: { fromChannelId: "c", byUserId: "u-walter" } }, ada),
    // Nobody named, or a person's own message: no tag.
    message("m3", { postedFrom: { fromChannelId: "c" } }, ada),
    message("m4", { postedFrom: { fromChannelId: "c", byUserId: "u-joao" } }, { type: "person", id: "u-joao" }),
  ];
  await renderApp(`/org/${ORG_ID}/c/${ENG_ID}`, { api: createFakeApi(state) });
  await settle(8);
  const tags = [...document.querySelectorAll(".msg-via")] as HTMLElement[];
  expect(tags.map((tag) => tag.textContent)).toEqual(["em nome de João", "em seu nome"]);
  expect(tags[0]?.getAttribute("title")).toBe("Ada enviou isto em nome de João");
});
