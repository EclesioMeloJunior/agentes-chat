import { afterEach, expect, test } from "bun:test";
import { and, eq, schema } from "@agenteschat/db";
import {
  addChannelMember,
  createChannel,
  duplicateChannel,
  listChannelOverrides,
  postPersonMessage,
  setChannelAgentAutoReply,
  setChannelOverride,
  updateChannel,
} from "../src";
import { addMember, type Fixture, setup } from "./fixtures";

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const members = async (channelId: string) =>
  (
    await f.db
      .select()
      .from(schema.channelMembers)
      .where(and(eq(schema.channelMembers.orgId, f.org.id), eq(schema.channelMembers.channelId, channelId)))
  ).map((m) => (m.userId ? `u:${m.userId}` : `a:${m.agentId}:${m.autoReply}`));

test("Duplicar canal copies settings, people, agents and exceptions, never messages", async () => {
  f = await setup({ reply: () => ({ chunks: ["ok"] }) });
  const bia = await addMember(f.db, f.org.id, "member", "bia");
  const source = await createChannel(f.db, f.owner.id, f.org.id, {
    name: "vendas",
    topic: "Pedidos da semana",
    visibility: "private",
    members: [{ userId: bia.id }, { agentId: f.agent.id }],
  });
  await setChannelAgentAutoReply(f.db, f.owner.id, f.org.id, source.id, f.agent.id, false);
  await updateChannel(f.db, f.owner.id, f.org.id, source.id, { replyInThreads: false, leadAgentId: f.agent.id });
  await setChannelOverride(f.db, f.owner.id, f.org.id, source.id, {
    target: { type: "person", id: bia.id },
    allow: [],
    deny: ["post"],
  });
  await postPersonMessage({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, source.id, { body: "só no original" });

  const { channel, left } = await duplicateChannel(f.db, f.owner.id, f.org.id, source.id);
  expect(left).toBe(0);
  expect(channel).toMatchObject({
    name: "vendas-2",
    topic: "Pedidos da semana",
    visibility: "private",
    replyInThreads: false,
    leadAgentId: f.agent.id,
  });
  expect((await members(channel.id)).sort()).toEqual((await members(source.id)).sort());
  const { overrides } = await listChannelOverrides(f.db, f.owner.id, f.org.id, channel.id);
  expect(overrides).toEqual([{ target: { type: "person", id: bia.id }, allow: [], deny: ["post"] }]);
  const copied = await f.db.select().from(schema.messages).where(eq(schema.messages.channelId, channel.id));
  expect(copied.filter((m) => m.body === "só no original")).toEqual([]);

  // The next copy takes the next free name, from the original's or the copy's.
  const again = await duplicateChannel(f.db, f.owner.id, f.org.id, channel.id);
  expect(again.channel.name).toBe("vendas-3");
});

test("a member who doesn't manage the channel can't duplicate it; agents they can't place stay out", async () => {
  f = await setup({ reply: () => ({ chunks: ["ok"] }) });
  const bia = await addMember(f.db, f.org.id, "member", "bia");
  await expect(duplicateChannel(f.db, bia.id, f.org.id, f.general.id)).rejects.toThrow();

  // Bia's own channel with the owner's agent in it: her copy keeps her people, not an agent that isn't hers.
  const mine = await createChannel(f.db, bia.id, f.org.id, { name: "minha" });
  await addChannelMember(f.db, f.owner.id, f.org.id, mine.id, { agentId: f.agent.id });
  const { channel, left } = await duplicateChannel(f.db, bia.id, f.org.id, mine.id);
  expect(left).toBe(1);
  expect(await members(channel.id)).toEqual([`u:${bia.id}`]);
});
