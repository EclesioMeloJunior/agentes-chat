import type { PubSub } from "@agenteschat/adapters";
import { and, asc, type Database, eq, isNull, schema, sql } from "@agenteschat/db";
import { setChannelOverride } from "./channel-permissions";
import { addChannelMember, CHANNEL_NAME_MAX, createChannel, managesChannel } from "./channels";
import { ForbiddenError, NotFoundError, ValidationError } from "./errors";
import { updateChannel } from "./management";
import { requireActiveMembership } from "./organizations";
import { isPersonalWorkspace } from "./workspace-mode";

const { agents, channels, channelMembers, channelPermissionOverrides: overrides } = schema;

/** The first free "<name>-2", "-3"… (a personal workspace's "<name> 2", ADR 0159), within the name's length. */
async function copyName(db: Database, orgId: string, name: string) {
  const sep = (await isPersonalWorkspace(db, orgId)) ? " " : "-";
  const base = name.replace(/[- ]\d+$/, "");
  const taken = new Set(
    (
      await db
        .select({ name: channels.name })
        .from(channels)
        .where(and(eq(channels.orgId, orgId), sql`lower(${channels.name}) like lower(${`${base.slice(0, 40)}%`})`))
    ).map((r) => r.name.toLowerCase()),
  );
  for (let n = 2; ; n++) {
    const tail = `${sep}${n}`;
    const candidate = `${base.slice(0, CHANNEL_NAME_MAX - tail.length)}${tail}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** A refusal of one member or exception: it stays out of the copy. Anything else stops the copy. */
const refused = (error: unknown) => error instanceof ForbiddenError || error instanceof ValidationError;

/**
 * "Duplicar canal": a new channel with the settings of `channelId` (topic, who may join, sector, answers in threads,
 * its people and agents with their auto-reply, its responsible agent and its exceptions), never its messages. Whoever
 * manages it and may create channels; each member and exception goes through the same checks as adding it by hand,
 * and what the actor may not place stays out, counted in `left`. `name`: the copy's; by default the first free
 * "<name>-2".
 */
export async function duplicateChannel(
  db: Database,
  actorId: string,
  orgId: string,
  channelId: string,
  input: { name?: string } = {},
  options: { pubsub?: PubSub } = {},
) {
  const membership = await requireActiveMembership(db, actorId, orgId);
  const [source] = await db
    .select()
    .from(channels)
    .where(and(eq(channels.id, channelId), eq(channels.orgId, orgId), isNull(channels.archivedAt)));
  if (source?.kind !== "channel") throw new NotFoundError("Channel not found");
  if (!(await managesChannel(db, membership, actorId, source))) {
    throw new ForbiddenError("Only who manages this channel can duplicate it");
  }
  const made = await createChannel(
    db,
    actorId,
    orgId,
    {
      name: input.name ?? (await copyName(db, orgId, source.name)),
      topic: source.topic,
      visibility: source.visibility,
      audienceRoleIds: source.audienceRoleIds,
      groupId: source.groupId,
    },
    options,
  );
  let left = 0;
  const placed = new Set<string>();
  // An archived agent stays in its channels' rows but in none of their lists: not copied, nor counted as left out.
  const members = await db
    .select({ userId: channelMembers.userId, agentId: channelMembers.agentId, autoReply: channelMembers.autoReply })
    .from(channelMembers)
    .leftJoin(agents, eq(agents.id, channelMembers.agentId))
    .where(and(eq(channelMembers.orgId, orgId), eq(channelMembers.channelId, source.id), isNull(agents.archivedAt)))
    .orderBy(asc(channelMembers.createdAt));
  for (const m of members) {
    if (m.userId === actorId) continue;
    try {
      await addChannelMember(
        db,
        actorId,
        orgId,
        made.id,
        m.agentId ? { agentId: m.agentId, autoReply: m.autoReply } : { userId: m.userId ?? "" },
        options,
      );
      if (m.agentId) placed.add(m.agentId);
    } catch (error) {
      if (!refused(error)) throw error;
      left++;
    }
  }
  const exceptions = await db
    .select()
    .from(overrides)
    .where(and(eq(overrides.orgId, orgId), eq(overrides.channelId, source.id)))
    .orderBy(asc(overrides.updatedAt));
  for (const o of exceptions) {
    const target = o.userId ? { type: "person" as const, id: o.userId } : { type: "role" as const, id: o.roleId ?? "" };
    try {
      await setChannelOverride(db, actorId, orgId, made.id, { target, allow: o.allow, deny: o.deny }, options);
    } catch (error) {
      if (!refused(error)) throw error;
      left++;
    }
  }
  const lead = source.leadAgentId && placed.has(source.leadAgentId) ? source.leadAgentId : null;
  const channel = await updateChannel(
    db,
    actorId,
    orgId,
    made.id,
    { replyInThreads: source.replyInThreads, ...(lead ? { leadAgentId: lead } : {}) },
    options,
  );
  return { channel, left };
}
