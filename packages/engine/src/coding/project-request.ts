import { and, asc, eq, schema } from "@agenteschat/db";
import { UUID } from "../authority";
import { ownTyped } from "../message-origin";
import { getMessage } from "../messages";
import { personBehindCall } from "../requester";
import type { ToolContext } from "../tools/types";

/** The request and this person's answers in this run, never a forwarded message, a tool result or a teammate's reply. */
export async function codingRequestTexts(ctx: ToolContext): Promise<string[]> {
  if (!UUID.test(ctx.runId) || !UUID.test(ctx.triggerMessageId)) return [];
  const person = await personBehindCall(ctx);
  if (!person) return [];
  const message = await getMessage(ctx.db, ctx.orgId, ctx.triggerMessageId);
  if (
    !message ||
    message.deletedAt ||
    message.channelId !== ctx.channelId ||
    message.authorUserId !== person ||
    !ownTyped(message)
  )
    return [];
  const q = schema.agentQuestions;
  const answers = await ctx.db
    .select({ answer: q.answer })
    .from(q)
    .where(
      and(
        eq(q.orgId, ctx.orgId),
        eq(q.channelId, ctx.channelId),
        eq(q.agentId, ctx.agentId),
        eq(q.runId, ctx.runId),
        eq(q.kind, "question"),
        eq(q.status, "answered"),
        eq(q.answeredByUserId, person),
      ),
    )
    .orderBy(asc(q.answeredAt));
  return [message.body, ...answers.flatMap(({ answer }) => (answer ? [answer] : []))];
}

/** A direct app choice in the request or an answer takes priority over a saved destination. */
export function requestedApp(texts: string[]) {
  for (let i = texts.length - 1; i >= 0; i--) {
    const text = texts[i]?.trim() ?? "";
    const app =
      /(?:^|\b(?:use|usar|usando|usa|via|with|using|in|no|pelo|para|pro)\s+(?:(?:o|the)\s+)?)(orca(?:-ide)?|t3(?:\s*code)?)\b/iu.exec(
        text,
      )?.[1];
    if (!app || /\b(?:sem|without|n[aã]o|never|do not|don't)\b[^.!?\n]{0,40}\b(?:orca|t3)\b/iu.test(text)) continue;
    if (/\borca\b/i.test(text) && /\bt3(?:code)?\b/i.test(text)) return;
    return /^orca/i.test(app) ? "orca" : "t3";
  }
}
