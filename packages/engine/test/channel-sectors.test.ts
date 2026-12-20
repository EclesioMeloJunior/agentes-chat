import { afterEach, beforeEach, expect, test } from "bun:test";
import { orgTopic } from "@agenteschat/adapters";
import { schema } from "@agenteschat/db";
import {
  createAgentGroup,
  createChannel,
  deleteAgentGroup,
  ForbiddenError,
  listAgentGroups,
  listChannels,
  mergeAgentGroups,
  NotFoundError,
  placeChannel,
} from "../src";
import { addMember, everyoneWithout, type Fixture, setup } from "./fixtures";

let f: Fixture;
beforeEach(async () => {
  f = await setup();
});
afterEach(() => f.close());

const deps = () => ({ db: f.db, pubsub: f.pubsub });

/** The channels as the sidebar reads them: [sector name or null, channel names in order]. */
async function sidebar(userId = f.owner.id) {
  const groups = await listAgentGroups(f.db, userId, f.org.id);
  const channels = await listChannels(f.db, userId, f.org.id);
  return [
    [null, channels.filter((c) => !c.groupId).map((c) => c.name)],
    ...groups.map((g) => [g.name, channels.filter((c) => c.groupId === g.id).map((c) => c.name)]),
  ];
}

async function sector(name: string, channelIds: string[] = []) {
  const groups = await createAgentGroup(deps(), f.owner.id, f.org.id, { name, channelIds });
  const made = groups.find((g) => g.name === name);
  if (!made) throw new Error("no sector");
  return made;
}

test("who manages channels and a channel's creator move it between sectors; nobody else", async () => {
  const product = await sector("Produto");
  const member = await addMember(f.db, f.org.id, "member");
  // A member creates a channel straight into the sector, and may move their own channel.
  const roadmap = await createChannel(f.db, member.id, f.org.id, { name: "roadmap", groupId: product.id });
  expect(roadmap.groupId).toBe(product.id);
  await placeChannel(f.db, member.id, f.org.id, roadmap.id, { groupId: null });
  // …but not someone else's.
  await expect(placeChannel(f.db, member.id, f.org.id, f.general.id, { groupId: product.id })).rejects.toBeInstanceOf(
    ForbiddenError,
  );
  // Who manages channels moves any of them.
  await placeChannel(f.db, f.owner.id, f.org.id, f.general.id, { groupId: product.id });
  expect(await sidebar()).toEqual([
    [null, ["roadmap"]],
    ["Produto", ["general"]],
  ]);
});

test("placing a channel puts it before another one, or at the end, and renumbers", async () => {
  const mkt = await sector("Marketing");
  const a = await createChannel(f.db, f.owner.id, f.org.id, { name: "marketing", groupId: mkt.id });
  const b = await createChannel(f.db, f.owner.id, f.org.id, { name: "campanhas", groupId: mkt.id });
  const c = await createChannel(f.db, f.owner.id, f.org.id, { name: "conteudo" });
  // Nobody arranged it yet: by name.
  expect((await sidebar())[1]).toEqual(["Marketing", ["campanhas", "marketing"]]);
  await placeChannel(f.db, f.owner.id, f.org.id, a.id, { groupId: mkt.id, beforeChannelId: b.id });
  await placeChannel(f.db, f.owner.id, f.org.id, c.id, { groupId: mkt.id, beforeChannelId: b.id });
  expect((await sidebar())[1]).toEqual(["Marketing", ["marketing", "conteudo", "campanhas"]]);
  // Arranged by hand: a new channel goes to the end.
  await createChannel(f.db, f.owner.id, f.org.id, { name: "anuncios", groupId: mkt.id });
  expect((await sidebar())[1]).toEqual(["Marketing", ["marketing", "conteudo", "campanhas", "anuncios"]]);
});

test("a new sector takes channels along; only who manages agents makes one, with channels they may move", async () => {
  const tech = await createChannel(f.db, f.owner.id, f.org.id, { name: "tech" });
  const bugs = await createChannel(f.db, f.owner.id, f.org.id, { name: "bugs" });
  await sector("Engenharia", [tech.id, bugs.id]);
  expect((await sidebar())[1]).toEqual(["Engenharia", ["tech", "bugs"]]);
  const member = await addMember(f.db, f.org.id, "member");
  const mine = await createChannel(f.db, member.id, f.org.id, { name: "mine" });
  await expect(
    createAgentGroup(deps(), member.id, f.org.id, { name: "Meu", channelIds: [mine.id] }),
  ).rejects.toBeInstanceOf(ForbiddenError);
});

test("a member who doesn't list every agent sees a sector holding a channel they see, not a private one's", async () => {
  await everyoneWithout(f.db, f.org.id, "view_all_agents");
  const open = await createChannel(f.db, f.owner.id, f.org.id, { name: "vendas" });
  const secret = await createChannel(f.db, f.owner.id, f.org.id, { name: "diretoria", visibility: "private" });
  await sector("Vendas", [open.id]);
  await sector("Diretoria", [secret.id]);
  const member = await addMember(f.db, f.org.id, "member");
  expect((await listAgentGroups(f.db, member.id, f.org.id)).map((g) => g.name)).toEqual(["Vendas"]);
});

test("deleting a sector sends its channels to the end of the ones in none, in their order", async () => {
  const x = await createChannel(f.db, f.owner.id, f.org.id, { name: "x-one" });
  const y = await createChannel(f.db, f.owner.id, f.org.id, { name: "a-two" });
  const eng = await sector("Engenharia", [x.id, y.id]);
  await deleteAgentGroup(deps(), f.owner.id, f.org.id, eng.id);
  expect(await sidebar()).toEqual([[null, ["general", "x-one", "a-two"]]]);
});

test("another org's sector is not found; a move tells the org to refetch", async () => {
  const [other] = await f.db.insert(schema.organizations).values({ name: "Other" }).returning();
  const [foreign] = await f.db
    .insert(schema.agentGroups)
    .values({ orgId: other?.id ?? "", name: "Theirs" })
    .returning();
  await expect(
    createChannel(f.db, f.owner.id, f.org.id, { name: "leak", groupId: foreign?.id ?? "" }),
  ).rejects.toBeInstanceOf(NotFoundError);
  await expect(
    placeChannel(f.db, f.owner.id, f.org.id, f.general.id, { groupId: foreign?.id ?? "" }),
  ).rejects.toBeInstanceOf(NotFoundError);

  const mine = await sector("Suporte");
  const seen: unknown[] = [];
  f.pubsub.subscribe(orgTopic(f.org.id), (e) => seen.push(e));
  await placeChannel(f.db, f.owner.id, f.org.id, f.general.id, { groupId: mine.id }, { pubsub: f.pubsub });
  expect(seen).toEqual([{ type: "org.broadcast", orgId: f.org.id, event: { type: "channels.layout" } }]);
});

test("merging a sector appends its channels to the other one's, in their order", async () => {
  const a = await createChannel(f.db, f.owner.id, f.org.id, { name: "a" });
  const b = await createChannel(f.db, f.owner.id, f.org.id, { name: "b" });
  const into = await sector("Financeiro", [f.general.id]);
  const from = await sector("Financeiro Norte", [b.id, a.id]);
  await mergeAgentGroups(deps(), f.owner.id, f.org.id, from.id, into.id);
  expect(await sidebar()).toEqual([
    [null, []],
    ["Financeiro", ["general", "b", "a"]],
  ]);
});
