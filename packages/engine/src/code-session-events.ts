import type { PubSub } from "@agenteschat/adapters";
import { and, type Executor, eq, isNotNull, schema } from "@agenteschat/db";
import { publishUserEvent } from "./events";

/**
 * Telling a code session's people that its row changed (ADR 0215): their list and the session's page read it again.
 * A leaf of its own, so whatever changes a session (its phones, the one writer, a device's answer) tells them without
 * importing `code-sessions.ts`, which imports those modules.
 */

const { channelMembers, codeSessions } = schema;

type Deps = { db: Executor; pubsub?: PubSub };

/** Sends `code_session.updated` (ids only) to every person in the session's channel; nothing without pub/sub. */
export async function announceCodeSession(
  deps: Deps,
  row: { id: string; orgId: string; channelId: string },
): Promise<void> {
  if (!deps.pubsub) return;
  const people = await deps.db
    .select({ userId: channelMembers.userId })
    .from(channelMembers)
    .where(and(eq(channelMembers.channelId, row.channelId), isNotNull(channelMembers.userId)));
  for (const p of people) {
    if (p.userId)
      await publishUserEvent(deps.pubsub, row.orgId, p.userId, { type: "code_session.updated", sessionId: row.id });
  }
}

/** `announceCodeSession` for a session known by its id; nothing when it is gone. */
export async function announceCodeSessionById(deps: Deps, orgId: string, sessionId: string): Promise<void> {
  if (!deps.pubsub) return;
  const [row] = await deps.db
    .select({ id: codeSessions.id, orgId: codeSessions.orgId, channelId: codeSessions.channelId })
    .from(codeSessions)
    .where(and(eq(codeSessions.orgId, orgId), eq(codeSessions.id, sessionId)))
    .limit(1);
  if (row) await announceCodeSession(deps, row);
}
