import { afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryRateLimiter, type SpeechProviderId } from "@agenteschat/adapters";
import { eq, schema } from "@agenteschat/db";
import {
  addAgentReaction,
  addReaction,
  claimLink,
  confirmLink,
  createOrganization,
  insertMessage,
  listReactions,
  listSurfaceDeliveries,
  lodiFor,
  mintLinkCode,
  openPersonAgentDm,
  postFromSurface,
  reactFromSurface,
  SURFACE_REACTION_WINDOW_MS,
  setSurface,
  switchLinkWorkspace,
  takeDeliveries,
  transcribeVoiceClip,
  type VoiceDeps,
} from "../src";
import { addMember, type Fixture, setup } from "./fixtures";

const { surfaceDeliveries, notifications, voiceClips } = schema;

let f: Fixture;
beforeEach(async () => {
  f = await setup({ rightHand: true });
  setSurface({
    id: "example chat",
    name: "Example Chat",
    openUrl: "https://chat.example.com/open?text={text}",
    only: null,
  });
});
afterEach(async () => {
  setSurface(null);
  await f.close();
});

const SENDER = "sender-4004";

async function link(userId = f.owner.id, externalId = SENDER) {
  const { code } = await mintLinkCode(f.db, userId, f.org.id);
  const { link } = await claimLink({ db: f.db }, { externalId, display: "+1 555 0100", profileName: "Ana", code });
  const view = await confirmLink({ db: f.db }, userId, link.id);
  await f.db.delete(surfaceDeliveries);
  return view;
}

async function lodi() {
  const agent = await lodiFor(f.db, f.org.id);
  if (!agent) throw new Error("no right hand");
  return agent;
}

/** A message in the owner's DM with the right hand: the person's, through the surface or the app, or the agent's. */
async function said(body: string, options: { via?: string; at?: Date; agent?: boolean } = {}) {
  const agent = await lodi();
  const dm = await openPersonAgentDm(f.db, f.org.id, f.owner.id, agent.id);
  return insertMessage(f.db, {
    orgId: f.org.id,
    channelId: dm.id,
    author: options.agent
      ? { type: "agent", agentId: agent.id, runId: null, hop: 0, stretchId: null }
      : { type: "person", userId: f.owner.id },
    body,
    meta: options.via ? { via: { kind: "surface", surface: "example chat", linkId: options.via } } : {},
    ...(options.at ? { createdAt: options.at } : {}),
  });
}

const react = (messageId: string, emoji: string | null, replaces?: string | null) =>
  reactFromSurface(
    { db: f.db, pubsub: f.pubsub, rateLimiter: createMemoryRateLimiter() },
    { externalId: SENDER, messageId, emoji, replaces },
  );

const mine = async (messageId: string) =>
  (await listReactions(f.db, f.org.id, messageId)).filter((r) => r.userIds.includes(f.owner.id)).map((r) => r.reaction);

test("in: a reaction in the chat is the person's own, changed and taken away with what it replaces", async () => {
  await link();
  const answer = await said("Pronto, enviei.", { agent: true });
  expect((await react(answer.id, "👍")).status).toBe("applied");
  expect(await mine(answer.id)).toEqual(["+1"]);
  // A 👍 on an agent's reply teaches it, as in the app.
  const [job] = await f.db.select().from(schema.outbox).where(eq(schema.outbox.kind, "context.feedback"));
  expect(job?.payload).toMatchObject({ messageId: answer.id, reaction: "+1" });

  // One made in the app stays when the chat's changes.
  await addReaction(f.db, f.owner.id, f.org.id, answer.id, "🎉");
  await react(answer.id, "❤️", "👍");
  expect((await mine(answer.id)).sort()).toEqual(["❤️", "🎉"].sort());
  await react(answer.id, null, "❤️");
  expect(await mine(answer.id)).toEqual(["🎉"]);
});

test("in: dropped for a message outside the DM, one that is gone, and an emoji the app can't store", async () => {
  await link();
  const answer = await said("Ok.", { agent: true });
  expect((await react(answer.id, "hello")).status).toBe("dropped");
  expect((await react(crypto.randomUUID(), "👍")).status).toBe("dropped");
  const other = await addMember(f.db, f.org.id, "member", "Bia");
  const theirs = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: (await openPersonAgentDm(f.db, f.org.id, other.id, (await lodi()).id)).id,
    author: { type: "person", userId: other.id },
    body: "oi",
  });
  expect((await react(theirs.id, "👍")).status).toBe("dropped");
  expect(await listReactions(f.db, f.org.id, theirs.id)).toEqual([]);
  // Still the link's checks first: a stranger is refused.
  const stranger = reactFromSurface(
    { db: f.db, pubsub: f.pubsub, rateLimiter: createMemoryRateLimiter() },
    { externalId: "sender-unknown", messageId: answer.id, emoji: "👍" },
  ).catch((e: { code?: string }) => e.code);
  expect(await stranger).toBe("surface.unlinked");
});

test("out: an agent's reaction to the person's own message from the surface is a reaction delivery, listed only when asked", async () => {
  const linked = await link();
  const asked = await said("valeu", { via: linked.id });
  await addAgentReaction(f.db, { orgId: f.org.id, agentId: (await lodi()).id, messageId: asked.id, reaction: "+1" });

  expect((await listSurfaceDeliveries({ db: f.db }, 50)).some((d) => d.kind === "reaction")).toBe(false);
  const listed = await listSurfaceDeliveries({ db: f.db }, 50, { reactions: true });
  const row = listed.find((d) => d.kind === "reaction");
  expect(row).toMatchObject({ messageId: asked.id, externalId: SENDER, reaction: { emoji: "👍" } });

  // Never a notice in the app, whatever the service says.
  await takeDeliveries({ db: f.db }, { sent: [], unsent: [row?.id ?? ""] });
  expect(await f.db.select().from(notifications)).toEqual([]);
});

test("out: nothing for a message typed in the app, a person's reaction, an ended link, or a closed window", async () => {
  const linked = await link();
  const agentId = (await lodi()).id;
  const queued = async () => (await f.db.select().from(surfaceDeliveries)).filter((d) => d.kind === "reaction").length;

  // The conversation there closed: the person's last message from the chat is older than the window.
  const stale = await said("ok", { via: linked.id, at: new Date(Date.now() - SURFACE_REACTION_WINDOW_MS - 60_000) });
  await addAgentReaction(f.db, { orgId: f.org.id, agentId, messageId: stale.id, reaction: "👀" });
  expect(await queued()).toBe(0);

  const typed = await said("ok");
  await addAgentReaction(f.db, { orgId: f.org.id, agentId, messageId: typed.id, reaction: "👀" });
  const fromChat = await said("ok", { via: linked.id });
  await addReaction(f.db, f.owner.id, f.org.id, fromChat.id, "🙏");
  expect(await queued()).toBe(0);

  // On a link that is no longer theirs.
  const old = await said("e agora?", { via: crypto.randomUUID() });
  await addAgentReaction(f.db, { orgId: f.org.id, agentId, messageId: old.id, reaction: "👀" });
  expect(await queued()).toBe(0);
});

test("a voice note, whose message id the service never got: reacted to and listed by the id it was posted with", async () => {
  const linked = await link();
  const voice: VoiceDeps = {
    db: f.db,
    pubsub: f.pubsub,
    blobs: f.artifactDeps.blobs,
    engines: () => [
      {
        id: "groq" as SpeechProviderId,
        model: "fake",
        nanoUsdPerHour: 0,
        minBilledSeconds: 0,
        file: async () => ({ text: "valeu" }),
      },
    ],
    limits: null,
    retentionDays: 90,
  };
  const posted = await postFromSurface(
    {
      db: f.db,
      pubsub: f.pubsub,
      judge: f.context.judge,
      artifacts: f.artifactDeps,
      voice,
      rateLimiter: createMemoryRateLimiter(),
    },
    {
      externalId: SENDER,
      inboundId: "in-voice-1",
      files: [],
      voice: { type: "audio/ogg", bytes: new Uint8Array(4000), durationMs: 2500 },
    },
  );
  expect(posted).toMatchObject({ status: "queued", messageId: null });
  const byInbound = (emoji: string | null, inboundId = "in-voice-1") =>
    reactFromSurface(
      { db: f.db, pubsub: f.pubsub, rateLimiter: createMemoryRateLimiter() },
      { externalId: SENDER, inboundId, emoji },
    );
  // Its job hasn't posted it yet: nothing to react to.
  expect((await byInbound("👍")).status).toBe("dropped");

  const [clip] = await f.db.select().from(voiceClips).where(eq(voiceClips.userId, f.owner.id));
  await transcribeVoiceClip(voice, clip?.id ?? "", { finalAttempt: false });
  const [sent] = await f.db.select().from(voiceClips).where(eq(voiceClips.userId, f.owner.id));
  const messageId = sent?.messageId ?? "";
  expect((await byInbound("👍")).status).toBe("applied");
  expect(await mine(messageId)).toEqual(["+1"]);
  expect((await byInbound("👍", "in-voice-unknown")).status).toBe("dropped");

  await addAgentReaction(f.db, { orgId: f.org.id, agentId: (await lodi()).id, messageId, reaction: "🙏" });
  const row = (await listSurfaceDeliveries({ db: f.db }, 50, { reactions: true })).find((d) => d.kind === "reaction");
  expect(row).toMatchObject({ messageId, linkId: linked.id, reaction: { emoji: "🙏", inboundId: "in-voice-1" } });
});

test("out: a newer reaction while one is already listed is queued too, so it still reaches the chat", async () => {
  const linked = await link();
  const agentId = (await lodi()).id;
  const asked = await said("pode enviar", { via: linked.id });
  await addAgentReaction(f.db, { orgId: f.org.id, agentId, messageId: asked.id, reaction: "👀" });
  const [first] = await listSurfaceDeliveries({ db: f.db }, 50, { reactions: true });
  expect(first?.reaction?.emoji).toBe("👀");

  await addAgentReaction(f.db, { orgId: f.org.id, agentId, messageId: asked.id, reaction: "✅" });
  await takeDeliveries({ db: f.db }, { sent: [first?.id ?? ""], unsent: [] });
  const next = await listSurfaceDeliveries({ db: f.db }, 50, { reactions: true });
  expect(next.map((d) => d.reaction?.emoji)).toEqual(["✅"]);
});

test("out: after the link moved to another workspace, an agent's reaction in the one before is told in the app", async () => {
  const linked = await link();
  const asked = await said("ok", { via: linked.id });
  const { organization: beta } = await createOrganization(f.db, f.owner.id, { name: "Beta", context: "Beta." });
  await switchLinkWorkspace({ db: f.db }, { userId: f.owner.id }, linked.id, beta.id);
  await addAgentReaction(f.db, { orgId: f.org.id, agentId: (await lodi()).id, messageId: asked.id, reaction: "👀" });
  expect((await f.db.select().from(surfaceDeliveries)).filter((d) => d.kind === "reaction")).toEqual([]);
  expect((await f.db.select().from(notifications)).length).toBeGreaterThan(0);
});
