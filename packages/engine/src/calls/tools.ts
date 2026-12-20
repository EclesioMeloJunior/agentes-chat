import type { VoiceService, VoiceWord } from "@agenteschat/adapters";
import { and, type Executor, eq, inArray, isNull, ne, schema, sql } from "@agenteschat/db";
import { browserOnDesktop } from "../browser/handoff";
import { clockOf } from "../format";
import type { ToolContext, ToolDefinition, ToolSource } from "../tools/types";
import { untrustedBlock } from "../untrusted";
import { CALL_SCREEN_OFF_JOB } from "./calls";
import { callChannel, callTranscript, markedLine } from "./recap";

const { agents, agentRuns, calls, callParticipants, messages } = schema;

export const READ_CALL_TRANSCRIPT_TOOL = "read_call_transcript";

/**
 * What was said in a call (ADR 0298), for an agent that reads its conversation: the same reach as `read_conversation`
 * (`readable`), never more. The call's id is on its recap card.
 */
export function callTranscriptTool(readable: (ctx: ToolContext) => Promise<{ channels: string[] }>): ToolDefinition {
  return {
    name: READ_CALL_TRANSCRIPT_TOOL,
    description:
      "Read what was said in a call, line by line with who said it and when: `call_id` is on the call's recap card (`callId`).",
    scope: "context:read",
    inputSchema: {
      type: "object",
      properties: { call_id: { type: "string", maxLength: 36 } },
      required: ["call_id"],
      additionalProperties: false,
    },
    async execute(input, ctx) {
      const notFound = { content: "Not found, or not a call you can read.", isError: true };
      const callId = typeof input.call_id === "string" ? input.call_id.trim() : "";
      if (!/^[0-9a-f-]{36}$/i.test(callId)) return notFound;
      const channelId = await callChannel(ctx.db, ctx.orgId, callId);
      if (!channelId || !(await readable(ctx)).channels.includes(channelId)) return notFound;
      const lines = await callTranscript(ctx.db, ctx.orgId, callId);
      if (lines.length === 0) return { content: "Nothing was heard in this call." };
      const text = lines.map((l) => `[${clockOf(l.startMs / 1000)}] ${l.speaker}: ${markedLine(l)}`).join("\n");
      return { content: untrustedBlock("call transcript", text, 60_000) };
    },
  };
}

/**
 * How long an agent's screen stays on its tile in the call after its work there ended: people look at what it found
 * while it answers, then the tile goes back to its face by itself.
 */
export const SCREEN_KEPT_MS = 60_000;

/** The live call a run works for (its trigger is a `call_ask` notice to its own agent, still in the call), or null. */
export async function callOfRun(
  db: Executor,
  run: { orgId: string; agentId: string; triggerMessageId: string },
): Promise<string | null> {
  const [m] = await db
    .select({
      authorAgentId: messages.authorAgentId,
      kind: sql<string | null>`${messages.meta}->'notice'->>'kind'`,
      callId: sql<string | null>`${messages.meta}->'notice'->'refs'->>'callId'`,
    })
    .from(messages)
    .where(and(eq(messages.id, run.triggerMessageId), eq(messages.orgId, run.orgId)));
  if (m?.kind !== "call_ask" || m.authorAgentId !== run.agentId || !m.callId) return null;
  return (await liveCallOf(db, run.orgId, run.agentId, { id: m.callId }))?.id ?? null;
}

/** The live call (by id, or in a conversation) the agent is in now. */
async function liveCallOf(db: Executor, orgId: string, agentId: string, where: { id: string } | { channelId: string }) {
  const [live] = await db
    .select({ id: calls.id, channelId: calls.channelId })
    .from(calls)
    .innerJoin(
      callParticipants,
      and(
        eq(callParticipants.callId, calls.id),
        eq(callParticipants.agentId, agentId),
        eq(callParticipants.state, "in"),
      ),
    )
    .where(
      and(
        eq(calls.orgId, orgId),
        "id" in where ? eq(calls.id, where.id) : eq(calls.channelId, where.channelId),
        eq(calls.state, "live"),
      ),
    )
    .limit(1);
  return live ?? null;
}

/** Whether people in a call can watch what the agent does on its computer: its desktop, where its browser runs too. */
const screenShows = (ctx: Pick<ToolContext, "db" | "orgId" | "agentId">, tool: string) =>
  tool.startsWith("desktop_") ? Promise.resolve(true) : browserOnDesktop(ctx.db, ctx.orgId, ctx.agentId);

/** Runs whose screen went on already, so the next tool call reads nothing. */
const shownRuns = new Set<string>();
const SHOWN_RUNS_MAX = 2000;

/**
 * A run's browser or desktop tool just worked: when that run is work asked out loud in a call, the agent's tile there
 * shows its computer, so the tile follows the computer rather than what the agent said it would do. Once per run.
 */
export async function callScreenInUse(
  voice: Pick<VoiceService, "shareAgent">,
  ctx: Pick<ToolContext, "db" | "orgId" | "agentId" | "runId" | "triggerMessageId">,
  tool: string,
) {
  if (!ctx.runId || shownRuns.has(ctx.runId)) return;
  if (shownRuns.size >= SHOWN_RUNS_MAX) shownRuns.clear();
  shownRuns.add(ctx.runId);
  const callId = await callOfRun(ctx.db, ctx);
  if (callId && (await screenShows(ctx, tool))) await voice.shareAgent(ctx.orgId, callId, ctx.agentId, true);
}

/**
 * The `call.screen_off` job, `SCREEN_KEPT_MS` after an agent's work for the call ended: its screen leaves its tile,
 * unless other work of its in that conversation still runs (that one's end turns it off).
 */
export async function callScreenIdle(
  deps: { db: Executor; voice: Pick<VoiceService, "shareAgent"> },
  input: { orgId: string; callId: string; agentId: string; runId: string },
) {
  const live = await liveCallOf(deps.db, input.orgId, input.agentId, { id: input.callId });
  if (!live) return;
  const [busy] = await deps.db
    .select({ id: agentRuns.id })
    .from(agentRuns)
    .where(
      and(
        eq(agentRuns.orgId, input.orgId),
        eq(agentRuns.agentId, input.agentId),
        eq(agentRuns.channelId, live.channelId),
        ne(agentRuns.id, input.runId),
        inArray(agentRuns.status, ["queued", "running"]),
      ),
    )
    .limit(1);
  if (!busy) await deps.voice.shareAgent(input.orgId, input.callId, input.agentId, false);
}

/** What `call.say` enqueues once a run's work for the call is over: its screen goes off a moment later. */
export const callScreenOffJob = (
  input: { orgId: string; callId: string; agentId: string; runId: string },
  now: Date,
) => ({
  orgId: input.orgId,
  kind: CALL_SCREEN_OFF_JOB,
  payload: { callId: input.callId, agentId: input.agentId, runId: input.runId },
  dedupeKey: `${CALL_SCREEN_OFF_JOB}:${input.runId}`,
  runAt: new Date(now.getTime() + SCREEN_KEPT_MS),
  maxAttempts: 3,
});

export const SHARE_CALL_SCREEN_TOOL = "share_call_screen";

export const SET_CALL_VOICE_TOOL = "set_call_voice";

const VOICE_KINDS = new Set(["feminine", "masculine"]);

/**
 * `set_call_voice` (ADR 0298): the agent changes its own voice in calls when someone asks ("fala com outra voz", "a
 * deeper voice"), saved as chosen, so no automatic pick takes it back. Listed only in a run in a conversation whose live
 * call the agent is in: its answer is then spoken in the new voice (`sayRunAnswer`).
 */
export function createCallVoiceToolSource(voice: Pick<VoiceService, "voices" | "shareAgent">): ToolSource {
  const tool: ToolDefinition = {
    name: SET_CALL_VOICE_TOOL,
    description:
      "Change your own voice in calls, when someone asks ('fala com outra voz', 'change your voice', 'a deeper voice'). `like`: other (any voice but yours), feminine, masculine, or a word for how it should sound (clear, warm, bright, soft, steady, calm, crisp, deep, light, lively, gentle, bold). Your reply after it is spoken in the new voice: ask them in a few words how it sounds.",
    scope: "",
    inputSchema: {
      type: "object",
      properties: { like: { type: "string", maxLength: 20 } },
      required: ["like"],
      additionalProperties: false,
    },
    describe: () => ({ title: "Change voice" }),
    async execute(input, ctx) {
      const like = String(input.like ?? "")
        .trim()
        .toLowerCase();
      const [me] = await ctx.db
        .select({ voiceId: agents.voiceId })
        .from(agents)
        .where(and(eq(agents.orgId, ctx.orgId), eq(agents.id, ctx.agentId)));
      const others = (await voice.voices(ctx.orgId)).filter((v) => v.id !== me?.voiceId);
      const byKind = VOICE_KINDS.has(like);
      const fits = others.filter((v) => (byKind ? v.kind === like : v.word === like));
      // A word it doesn't know ("other", "nova"): any voice but its own.
      const pool = byKind || fits.length ? fits : others;
      if (pool.length === 0)
        return { content: "No other voice sounds like that here. Say so, in a few words.", isError: true };
      const taken = new Set(
        (
          await ctx.db
            .select({ voiceId: agents.voiceId })
            .from(agents)
            .where(and(eq(agents.orgId, ctx.orgId), ne(agents.id, ctx.agentId), isNull(agents.archivedAt)))
        ).map((a) => a.voiceId),
      );
      // A voice no other agent here has, while there is one.
      const pick = pool.find((v) => !taken.has(v.id)) ?? (pool[0] as VoiceWord);
      await ctx.db
        .update(agents)
        .set({ voiceId: pick.id, voiceSource: "chosen" })
        .where(and(eq(agents.orgId, ctx.orgId), eq(agents.id, ctx.agentId)));
      return { content: `Your voice in calls is now the ${pick.word} one. Ask them in a few words how it sounds.` };
    },
  };
  // `share_call_screen`: its computer on its tile, or off it when someone asks it to stop sharing or close it all.
  const share: ToolDefinition = {
    name: SHARE_CALL_SCREEN_TOOL,
    description:
      "Show your computer's screen on your tile in this call (show: true), or stop showing it (show: false) when someone asks you to stop sharing, close it, or when you're done showing it. Your screen also shows by itself while your work for the call uses your browser or desktop, and leaves a minute after that work ends.",
    scope: "",
    inputSchema: {
      type: "object",
      properties: { show: { type: "boolean" } },
      required: ["show"],
      additionalProperties: false,
    },
    describe: (input) => ({ title: input.show === false ? "Stop sharing screen" : "Share screen" }),
    async execute(input, ctx) {
      const show = input.show !== false;
      const live = await liveCallOf(ctx.db, ctx.orgId, ctx.agentId, { channelId: ctx.channelId });
      if (!live) return { content: "You aren't in a call in this conversation now.", isError: true };
      if (show && !(await screenShows(ctx, ""))) {
        return {
          content: "Your browser works out of sight, so your screen can't show in calls. Say so in a few words.",
          isError: true,
        };
      }
      await voice.shareAgent(ctx.orgId, live.id, ctx.agentId, show);
      return { content: show ? "Your screen shows in the call now." : "Your screen no longer shows in the call." };
    },
  };
  return {
    name: "call-voice",
    async tools(ctx) {
      return (await liveCallOf(ctx.db, ctx.orgId, ctx.agentId, { channelId: ctx.channelId })) ? [tool, share] : [];
    },
  };
}
