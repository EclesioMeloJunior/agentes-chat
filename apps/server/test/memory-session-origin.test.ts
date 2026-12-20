import { afterEach, beforeEach, expect, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import { insertContextItem, insertMessage } from "@agenteschat/engine";
import { browser, createTestServer, joinByInvitation, seedOrg, signUp, type TestServer } from "./harness";

/**
 * Memory kept in a code session names the session by its title, never by its conversation's internal name (ADR 0215
 * §19), closed sessions included, and only for the session's people.
 */

let t: TestServer;
beforeEach(async () => {
  t = await createTestServer({ reply: () => ({ chunks: ["ok"] }) });
});
afterEach(() => t.close());

type Memory = {
  id: string;
  source: string;
  origin: { by: string; channel: string | null; session?: string | null };
};

test("a session's memory names the session by its title, closed or not; only its people see it", async () => {
  const owner = browser(t);
  await signUp(owner, "owner@example.com");
  const { orgId, channelId, agentId } = await seedOrg(owner);
  const bia = await joinByInvitation(t, owner, orgId, "bia@example.com");
  const [ana] = await t.db.select().from(schema.users).where(eq(schema.users.email, "owner@example.com"));
  if (!ana) throw new Error("no owner");

  const [code] = await t.db
    .insert(schema.channels)
    .values({ orgId, name: "code-1a2b3c4d", kind: "code", visibility: "private", createdByUserId: ana.id })
    .returning();
  if (!code) throw new Error("no channel");
  await t.db.insert(schema.channelMembers).values([
    { orgId, channelId: code.id, userId: ana.id },
    { orgId, channelId: code.id, agentId },
  ]);
  const root = await insertMessage(t.db, {
    orgId,
    channelId: code.id,
    author: { type: "person", userId: ana.id },
    body: "Code session: Fix the coupon banner",
  });
  await t.db.insert(schema.codeSessions).values({
    orgId,
    channelId: code.id,
    rootMessageId: root.id,
    agentId,
    repo: "acme/app",
    repoDir: "repos/acme/app",
    title: "Fix the coupon banner",
    branch: "agentes/dev/fix-coupon-banner-1a2b",
    worktreePath: ".worktrees/c-1a2b3c4d",
    worktreeState: "ready",
    createdBy: ana.id,
  });
  const item = (channelIds: string[], content: string) =>
    insertContextItem(t.db, {
      orgId,
      kind: "fact",
      scopeType: "agent",
      scopeId: agentId,
      agentId,
      channelIds,
      content,
      evidence: [{ type: "self", ref: agentId, agentId, at: new Date().toISOString() }],
      createdByKind: "agent",
      createdById: agentId,
    });
  const fromSession = await item([code.id], "The coupon banner sits above the cart total.");
  const fromGeneral = await item([channelId], "Releases go out on Thursdays.");

  const agentMemories = async (b: typeof owner) =>
    ((await (await b(`/api/app/organizations/${orgId}/agents/${agentId}/memories`)).json()) as { memories: Memory[] })
      .memories;
  const orgMemories = async (b: typeof owner) =>
    ((await (await b(`/api/app/organizations/${orgId}/memories`)).json()) as { memories: Memory[] }).memories;

  const check = (memories: Memory[]) => {
    const session = memories.find((m) => m.id === fromSession.id);
    expect(session?.origin).toMatchObject({ by: "agent", channel: null, session: "Fix the coupon banner" });
    expect(session?.source).toContain('Noted by the agent in the session "Fix the coupon banner"');
    expect(session?.source).not.toContain("code-1a2b3c4d");
    const general = memories.find((m) => m.id === fromGeneral.id);
    expect(general?.origin).toMatchObject({ by: "agent", channel: "general", session: null });
    expect(general?.source).toContain("in #general");
  };
  check(await agentMemories(owner));
  check(await orgMemories(owner));

  // Closed: its memory is still recalled where everyone reads the session, so its people still see it.
  const now = new Date();
  await t.db.update(schema.codeSessions).set({ archivedAt: now }).where(eq(schema.codeSessions.channelId, code.id));
  await t.db.update(schema.channels).set({ archivedAt: now }).where(eq(schema.channels.id, code.id));
  check(await agentMemories(owner));

  // Someone not in the session: never its memory.
  const seen = (await agentMemories(bia)).map((m) => m.id);
  expect(seen).toContain(fromGeneral.id);
  expect(seen).not.toContain(fromSession.id);
});
