import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { createFakeVoiceService } from "@agenteschat/adapters";
import { eq, schema } from "@agenteschat/db";
import {
  applyVoiceEvents,
  type CallsEngine,
  callStageChanged,
  createChannel,
  endCall,
  forgetVoiceConfig,
  getCall,
  inviteAgent,
  type LiveDocs,
  startOrJoinCall,
  voiceReply,
} from "../src";
import { type Fixture, setup } from "./fixtures";
import { liveDocsFor, makeLiveFile, until } from "./live-fixtures";

let f: Fixture;
let calls: CallsEngine;
let live: LiveDocs;

beforeAll(async () => {
  f = await setup({ reply: () => ({ chunks: ["Can you see it?"] }) });
  // The server's wiring: an agent coming into a file or leaving it moves the stage of the calls it is in.
  live = liveDocsFor(f, "stage", { onAgentHere: (input) => callStageChanged({ db: f.db, pubsub: f.pubsub }, input) });
});
afterAll(async () => {
  await live.stop();
  await f.close();
});

beforeEach(() => {
  forgetVoiceConfig();
  calls = {
    db: f.db,
    pubsub: f.pubsub,
    voice: createFakeVoiceService(),
    gateway: f.gateway,
    replyModel: async () => f.agent.model,
    recapModel: async () => f.agent.model,
  };
});

async function callWithAgent(name: string) {
  const room = await createChannel(f.db, f.owner.id, f.org.id, { name, visibility: "public" }, { pubsub: f.pubsub });
  await f.db.insert(schema.channelMembers).values({ orgId: f.org.id, channelId: room.id, agentId: f.agent.id });
  const { call } = await startOrJoinCall(calls, f.owner.id, f.org.id, room.id);
  await inviteAgent(calls, f.owner.id, f.org.id, call.id, f.agent.id);
  await applyVoiceEvents(calls, [
    { id: `in-${call.id}`, type: "agent_state", callId: call.id, agentId: f.agent.id, state: "joined", voice: "on" },
  ]);
  return { call, room };
}

const view = (callId: string) => getCall(f, f.owner.id, f.org.id, callId);

test("an agent in a call that works in a live file puts it on the call's stage, and takes it off as it leaves", async () => {
  const { call, room } = await callWithAgent("stage-a");
  const events = f.listen(room.id);
  expect((await view(call.id)).work).toBeNull();
  const sheet = await makeLiveFile(f, "spreadsheet", { title: "Q4 forecast" });
  const who = { agentId: f.agent.id, runId: crypto.randomUUID() };

  await live.setAgentPresence(f.org.id, sheet.id, who, { mode: "editing" });
  await until(() => events.some((e) => e.type === "call.updated"), "call.updated");
  expect((await view(call.id)).work).toEqual({ agentId: f.agent.id, fileId: sheet.id, kind: "spreadsheet" });

  // The talker knows what the room is looking at: the agent may ask whether they see it.
  await voiceReply(
    calls,
    {
      callId: call.id,
      agentId: f.agent.id,
      system: "In a call.",
      messages: [{ role: "user", content: "Hi" }],
      maxTokens: 50,
    },
    () => {},
  );
  const last = f.provider.calls.at(-1)?.request.messages.at(-1)?.content;
  expect(JSON.stringify(last)).toContain(`your spreadsheet \\"Q4 forecast\\", live`);

  // Leaving the file clears the stage (after the presence's linger).
  await live.setAgentPresence(f.org.id, sheet.id, who, null);
  await until(() => events.filter((e) => e.type === "call.updated").length >= 2, "the second call.updated");
  expect((await view(call.id)).work).toBeNull();
  await endCall(calls, call.id, "empty");
});

test("the newest file wins the stage; leaving an older one leaves it; the agent leaving the call clears it", async () => {
  const { call } = await callWithAgent("stage-b");
  const doc = await makeLiveFile(f, "slides", { title: "Plan" });
  const sheet = await makeLiveFile(f, "spreadsheet", { title: "Numbers" });
  const input = { orgId: f.org.id, agentId: f.agent.id };
  expect(await callStageChanged(f, { ...input, fileId: doc.id, here: true })).toBe(1);
  // Said again: nothing changes, nothing is published.
  expect(await callStageChanged(f, { ...input, fileId: doc.id, here: true })).toBe(0);
  expect(await callStageChanged(f, { ...input, fileId: sheet.id, here: true })).toBe(1);
  expect(await callStageChanged(f, { ...input, fileId: doc.id, here: false })).toBe(0);
  expect((await view(call.id)).work?.fileId).toBe(sheet.id);
  // A file in the trash leaves the stage to the tiles.
  await f.db.update(schema.artifacts).set({ deletedAt: new Date() }).where(eq(schema.artifacts.id, sheet.id));
  expect((await view(call.id)).work).toBeNull();
  await f.db.update(schema.artifacts).set({ deletedAt: null }).where(eq(schema.artifacts.id, sheet.id));
  await applyVoiceEvents(calls, [
    { id: `out-${call.id}`, type: "agent_state", callId: call.id, agentId: f.agent.id, state: "left", voice: "on" },
  ]);
  const [row] = await f.db.select().from(schema.calls).where(eq(schema.calls.id, call.id));
  expect([row?.stageAgentId, row?.stageFileId]).toEqual([null, null]);
  // Not in any call: a file it opens puts nothing anywhere.
  expect(await callStageChanged(f, { ...input, fileId: doc.id, here: true })).toBe(0);
});
