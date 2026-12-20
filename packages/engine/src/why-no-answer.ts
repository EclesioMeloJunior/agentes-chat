import { type AiStatusDeps, agentAiStates } from "./ai-status";
import { readableChannelIds } from "./channels";
import { describeMessages, messageIdOf } from "./message-links";
import { operatorExplainMessage } from "./operator-runs";
import { personBehindCall } from "./requester";
import { DEFAULT_CAP, UNDER_NEED_GATE } from "./router";
import type { ToolDefinition } from "./tools/types";

export const WHY_NO_ANSWER_TOOL = "why_no_answer";

/** What `hop_limit` is checked against here: the server's own limit only tells a chain apart from a person. */
const MAX_HOPS = 100;

/**
 * What each routing marker of a decision for nobody means, and its way out. A function: the setup tools load this
 * module while the router's may still be loading.
 */
const markerWords = (): Record<string, string> => ({
  [UNDER_NEED_GATE]: "the router read it as needing no agent. Way out: mention the agent.",
  "held back": "the router read it as an ok or a thanks, which gets a reaction, not a reply.",
  "for people": "it mentions people, so it is for them. Way out: mention the agent too.",
  "already answered by another agent": "another agent already answered it in this conversation.",
  [DEFAULT_CAP]: "the channel reached its hour's cap of answers nobody asked for by name. Way out: mention the agent.",
});

/**
 * The right hand's answer to "why didn't @ada answer?" (or stop): what routing decided on one message, each agent's
 * state there now and its run's end, with one way out per cause. Built on the operators' `operatorExplainMessage`, for
 * a message the person behind the call reads. Never the message's words: only facts and codes.
 */
export function whyNoAnswerTool(deps: { ai?: Pick<AiStatusDeps, "gateway" | "machines"> }): ToolDefinition {
  return {
    name: WHY_NO_ANSWER_TOOL,
    description:
      "Find out why agents did not answer a message, or why their answer stopped: what the router decided, each agent's state in that conversation now (answers on its own or only when mentioned, may talk to the author, AI signed in, budget) and how its run ended, each with its way out. Give `message`: its id or link (read_conversation finds it). Only a message the person who asked can read.",
    scope: "setup:write",
    inputSchema: {
      type: "object",
      properties: { message: { type: "string", minLength: 1, maxLength: 300, description: "Its id or link." } },
      required: ["message"],
      additionalProperties: false,
    },
    describe: () => ({ title: "Check why an agent didn't answer" }),
    async execute(input, ctx) {
      const person = await personBehindCall(ctx);
      if (!person) return { content: "Only a person's request checks why an agent didn't answer.", isError: true };
      const notFound = { content: "Not found, or not a conversation the person who asked can read.", isError: true };
      const id = messageIdOf(String(input.message ?? ""), ctx.orgId);
      const [m] = id ? await describeMessages(ctx.db, ctx.orgId, [id]) : [];
      if (!m || !(await readableChannelIds(ctx.db, ctx.orgId, person, [m.channelId])).has(m.channelId)) return notFound;
      const found = await operatorExplainMessage(ctx.db, m.id, { maxHops: MAX_HOPS });
      if (!found || found.message.orgId !== ctx.orgId) return notFound;
      const ai = deps.ai
        ? await agentAiStates(
            { db: ctx.db, ...deps.ai },
            ctx.orgId,
            found.agents.map((a) => a.agentId),
          )
        : new Map();
      return { content: whyNoAnswerText(found, ai) };
    },
  };
}

/** The way out of an agent's AI that isn't ready, as `why_no_answer` and `explain_agent` say it. */
export const aiWayOut = (state: { reason?: string | undefined }) =>
  state.reason === "not_signed_in"
    ? "sign its AI account in again (offer_connect_ai)"
    : "connect or fix its AI (offer_connect_ai)";

type Explained = NonNullable<Awaited<ReturnType<typeof operatorExplainMessage>>>;

/** The facts as lines the right hand turns into words for the person. */
export function whyNoAnswerText(
  found: Explained,
  ai: Map<string, { state: string; reason?: string | undefined }>,
): string {
  const { verdict, skipped, routing, workspace, message } = found;
  const handle = (agentId: string) => `@${found.agents.find((a) => a.agentId === agentId)?.handle ?? agentId}`;
  const lines = [`Message ${message.id} (${message.authorType}'s, in a ${message.channelKind ?? "conversation"}).`];
  lines.push(`Verdict: ${verdict}${skipped ? ` (${skipped})` : ""}.`);
  if (workspace.deleting || workspace.billingHold || skipped === "workspace_paused")
    lines.push(
      `The workspace is ${workspace.deleting ? "being deleted" : workspace.billingHold ? `on hold (${workspace.billingHold})` : "paused"}: agents don't work until that is settled. Way out: offer_open_page to billing.`,
    );
  if (routing) {
    const picked = routing.selectedAgentIds.map(handle);
    lines.push(
      `Routing: ${routing.strategy}${picked.length ? `, gave it to ${picked.join(", ")}` : ", gave it to nobody"}${routing.reasonCodes.length ? ` (${routing.reasonCodes.join("; ")})` : ""}.`,
    );
    if (routing.strategy === "none" && !routing.error)
      lines.push(
        "Nothing in this workspace reads messages that mention nobody: no TypeSafe or OpenRouter key, no API key with a small model, and no plan picks for this person. So agents answer mentions, replies, follow-ups and what is said to the room (by the channel's responsible agent, else its oldest agent, up to the hour's default picks), but not an ok, what names a person or another agent, or people talking among themselves. Way out: mention the agent, set a responsible agent for the channel (set_channel_lead), or add one of those keys (offer_connect_ai).",
      );
    else if (routing.strategy === "none")
      lines.push("Every router step failed on it. Way out: mention the agent, and try again later.");
    const words = markerWords();
    for (const code of routing.reasonCodes) if (words[code]) lines.push(`- ${code}: ${words[code]}`);
  }
  if (verdict === "no_ai") lines.push("No agent here had an AI to think with. Way out: offer_connect_ai.");
  if (verdict === "job_pending") lines.push("It is still waiting to be routed: give it a minute.");
  if (verdict === "job_failed") lines.push("Routing it failed on the server. Way out: mention the agent.");
  if (skipped === "direct_conversation") lines.push("A direct conversation: its agent answers without routing.");
  if (skipped === "no_candidates")
    lines.push("No agent here answers this person's messages that mention nobody (see each agent below).");
  lines.push("Agents:");
  for (const a of found.agents) {
    const facts: string[] = [];
    const out: string[] = [];
    if (a.mentioned) facts.push("mentioned");
    if (a.selected) facts.push("picked");
    if (a.now.archived) facts.push("archived");
    if (a.now.held) facts.push("held by the operators");
    if (!a.now.inChannel) {
      facts.push("not in this conversation");
      out.push("add it to the channel (propose_settings_change)");
    } else if (a.now.autoReply === false) {
      facts.push("answers here only when mentioned");
      out.push('mention it, or turn on "On its own" for it here (propose_settings_change)');
    }
    if (a.now.mayTalk === false) {
      facts.push("may not talk to the message's author");
      out.push("add that person to who may talk to it (propose_settings_change)");
    }
    if (a.now.overBudget) {
      facts.push("its monthly budget is spent");
      out.push("raise its budget (propose_settings_change)");
    }
    const state = ai.get(a.agentId);
    if (state && state.state !== "ready") {
      facts.push(`AI ${state.state}${state.reason ? ` (${state.reason})` : ""}`);
      out.push(aiWayOut(state));
    }
    const run = a.run;
    if (run) {
      facts.push(
        `run ${run.status}${run.errorCode ? ` (${run.errorCode})` : ""}${run.waitCode ? `, waiting on ${run.waitCode}` : ""}`,
      );
      if (run.status === "failed") out.push("Continuar on its failed line, or mention it again");
    }
    lines.push(
      `- @${a.handle}: ${facts.join(", ") || "nothing stands in its way"}${out.length ? `. Way out: ${out.join("; ")}` : ""}.`,
    );
  }
  return lines.join("\n");
}
