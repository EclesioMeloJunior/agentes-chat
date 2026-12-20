import type { Message } from "@agenteschat/client";
import { ENG_ID, NOW } from "../../test/fake-api";

/** A message in #eng (or `channelId`), `minutes` before the fake clock's now. */
export function said(
  id: string,
  author: Message["author"],
  body: string,
  minutes: number,
  extra: Partial<Message> = {},
  channelId = ENG_ID,
): Message {
  return {
    id,
    channelId,
    threadId: null,
    author,
    body,
    mentionedAgentIds: [],
    agentRunId: null,
    createdAt: new Date(NOW.getTime() - minutes * 60_000).toISOString(),
    ...extra,
  } as Message;
}
