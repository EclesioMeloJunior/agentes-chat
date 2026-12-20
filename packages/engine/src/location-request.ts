import type { PubSub } from "@agenteschat/adapters";
import { and, type Database, eq, isNotNull, ne, schema } from "@agenteschat/db";
import { runAuthorityById } from "./authority";
import { requireChannelAccess } from "./channels";
import { consultedFor, NO_PERSON_READS } from "./consultations";
import { isAgentOnlyDm } from "./dms";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { type AgentQuestion, closeByPerson, QUESTION_MAX_CHARS } from "./questions";
import type { ToolDefinition, ToolSource } from "./tools/types";

const { agentQuestions, channelMembers, channels } = schema;

/**
 * The location request (ADR 0277): an agent asks the person behind its run to share where they are, once, for what
 * they asked ("a good restaurant open near here?"). It is a question of its own kind (`agent_questions.kind`): the
 * run waits on it as on `ask_user`, the card offers Share and Decline, and the person's device sends the point. The
 * agent reads the point; the card shows only the place the device named, and only where the asker alone reads.
 * Finding places near it is the agent's own web search and browser: no maps service of ours.
 */
export const ASK_LOCATION_TOOL = "ask_location";

/** A place name the device's geocoder gave, kept to one plain line. */
export const LOCATION_ADDRESS_MAX = 200;

const ROUTINE_REFUSAL =
  "This is background work: nobody is here to share a location. Use a place the people named, or say in your report that you need one.";
const NO_PERSON =
  "No person is behind this work, so nobody could share a location: go on with a place someone named, or say you need one.";
const tooLong = (length: number) =>
  `Not asked: \`message\` is ${length} characters, and the card holds one short question (at most ${QUESTION_MAX_CHARS}). Call ask_location again with it shorter.`;

export function createAskLocationToolSource(): ToolSource {
  const tool: ToolDefinition = {
    name: ASK_LOCATION_TOOL,
    description:
      "Ask the person you're helping to share where they are, once, when what they asked depends on it: places, routes or what's open near them. Not when they already said where they are, or when a city or neighborhood they named is enough. Their app shows a card with Share and Decline; you get the point (latitude, longitude, accuracy) and the place their phone names, for this request only. `message` is what you say to them, in their language, as you would in the chat: one short question that says what you'll do with it (e.g. \"Can you share your location? Then I'll find restaurants open near you.\"). The card shows it: don't write it in your text too; after calling, end your turn. To find places near the point, use web search; a maps site in your browser only when its results aren't enough.",
    scope: "",
    inputSchema: {
      type: "object",
      properties: {
        // No maxLength: a longer one gets `tooLong`, which says what to do instead.
        message: { type: "string", minLength: 1 },
      },
      required: ["message"],
      additionalProperties: false,
    },
    async execute(input, ctx) {
      if (ctx.background) return { content: ROUTINE_REFUSAL, isError: true };
      const [channel] = await ctx.db
        .select({ kind: channels.kind, dmKey: channels.dmKey })
        .from(channels)
        .where(and(eq(channels.id, ctx.channelId), eq(channels.orgId, ctx.orgId)));
      // In an agents' DM only a run answering for a person may ask: its card goes where that person asked.
      if (channel && isAgentOnlyDm(channel) && !(await consultedFor(ctx))) {
        return { content: NO_PERSON_READS, isError: true };
      }
      const text = typeof input.message === "string" ? input.message.trim() : "";
      if (!text) return { content: "Say in `message` what you'll do with their location.", isError: true };
      if (text.length > QUESTION_MAX_CHARS) return { content: tooLong(text.length), isError: true };
      // Only the person behind the run shares, never anyone else in the room.
      const { personId } = await runAuthorityById(ctx.db, ctx.orgId, ctx.runId);
      if (!personId) return { content: NO_PERSON, isError: true };
      return { content: "", waitForAnswer: { text, choices: null, requestedForUserId: personId, kind: "location" } };
    },
  };
  return { name: "location", tools: async () => [tool] };
}

/** What a device sends to share its location once. */
export interface SharedLocationInput {
  latitude: number;
  longitude: number;
  /** The accuracy radius, in meters. */
  accuracy: number;
  /** The place as the device's own geocoder named it; none on the web. */
  address?: string | null;
  /** The person allowed only an approximate location (iOS Precise off, Android coarse only). */
  approximate?: boolean;
}

/** One plain line, at most `LOCATION_ADDRESS_MAX` characters: no control characters, quotes or line breaks. */
function plainPlace(address: string | null | undefined): string | null {
  if (typeof address !== "string") return null;
  const line = address
    .replace(/[\p{Cc}\p{Cf}"`]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return line ? line.slice(0, LOCATION_ADDRESS_MAX).trim() : null;
}

const finite = (n: unknown, min: number, max: number) =>
  typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;

/** The point as the agent reads it: 5 decimals (about a meter), the accuracy rounded, the place quoted. */
export function locationAnswer(point: SharedLocationInput, place: string | null): string {
  const accuracy = Math.max(1, Math.round(point.accuracy));
  const parts = [
    `latitude ${point.latitude.toFixed(5)}, longitude ${point.longitude.toFixed(5)}, accurate to about ${accuracy} m`,
  ];
  if (point.approximate) parts.push("approximate: they allowed only an approximate location");
  const where = place ? ` Their phone names the place "${place}".` : "";
  return `${parts.join("; ")}.${where}`;
}

/**
 * Whether only this person reads the conversation: a DM with no other person in it. The place the device named is
 * kept on the card only there; in a group or a channel the card says it was shared, and no more (ADR 0277).
 */
async function readAlone(db: Database, orgId: string, channelId: string, userId: string) {
  const [channel] = await db
    .select({ kind: channels.kind })
    .from(channels)
    .where(and(eq(channels.id, channelId), eq(channels.orgId, orgId)));
  if (channel?.kind !== "dm") return false;
  const [other] = await db
    .select({ userId: channelMembers.userId })
    .from(channelMembers)
    .where(
      and(eq(channelMembers.channelId, channelId), isNotNull(channelMembers.userId), ne(channelMembers.userId, userId)),
    )
    .limit(1);
  return !other;
}

/**
 * The person shares their location for an open location request, from its card: only the one it asks (the person
 * behind the run), once. The agent's run resumes with the point; the card keeps the place only where they alone read.
 */
export async function shareLocation(
  deps: { db: Database; pubsub?: PubSub },
  actorId: string,
  orgId: string,
  questionId: string,
  input: SharedLocationInput,
): Promise<AgentQuestion> {
  const { db } = deps;
  const [current] = await db
    .select()
    .from(agentQuestions)
    .where(and(eq(agentQuestions.id, questionId), eq(agentQuestions.orgId, orgId)));
  if (!current) throw new NotFoundError("Question not found");
  await requireChannelAccess(db, actorId, orgId, current.channelId);
  if (current.kind !== "location") throw new ValidationError("This question doesn't ask for a location");
  if (current.requestedForUserId !== actorId) throw new ForbiddenError("This request is for someone else");
  if (current.status !== "open") throw new ConflictError("This request was already answered or expired");
  if (
    !finite(input.latitude, -90, 90) ||
    !finite(input.longitude, -180, 180) ||
    !finite(input.accuracy, 0, 1_000_000)
  ) {
    throw new ValidationError("Send a latitude, a longitude and their accuracy in meters");
  }
  const place = plainPlace(input.address);
  const approximate = input.approximate === true;
  const shown = place && (await readAlone(db, orgId, current.channelId, actorId)) ? place : null;
  return closeByPerson(deps, current, {
    status: "answered",
    answer: locationAnswer({ ...input, approximate }, place),
    answeredByUserId: actorId,
    sharedLocation: { address: shown, approximate },
  });
}
