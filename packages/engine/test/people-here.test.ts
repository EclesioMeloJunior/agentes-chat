import { afterEach, expect, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import { type ModelRequest, systemText } from "@agenteschat/providers";
import {
  assignHandle,
  createAgent,
  createOrganization,
  drainOutbox,
  findMember,
  openPersonAgentDm,
  PEOPLE_IN_PROMPT,
  peopleHere,
  peoplePrompt,
  postPersonMessage,
  recordAudit,
} from "../src";
import { addMember, addUser, type Fixture, setup } from "./fixtures";

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

/** A member with their @handle, as joining a workspace gives one. */
async function member(name: string) {
  const user = await addMember(f.db, f.org.id, "member", name);
  await assignHandle(f.db, f.org.id, user.id);
  return user;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Débora writes to the agent in her DM with it: nobody else knows that DM is there. */
async function deboraWrites() {
  const debora = await member("Débora Souza");
  const dm = await openPersonAgentDm(f.db, f.org.id, debora.id, f.agent.id);
  await postPersonMessage({ db: f.db, pubsub: f.pubsub }, debora.id, f.org.id, dm.id, {
    body: "o plano secreto de março",
  });
  await drainOutbox(f.db, f.handlers);
  return { debora, dm };
}

/** The agent DMed `toUserId` at `requesterUserId`'s request, as `send_dm` records it. */
const sentFor = (requesterUserId: string, toUserId: string) =>
  recordAudit(f.db, {
    orgId: f.org.id,
    actor: { type: "agent", id: f.agent.id },
    action: "message.sent_dm",
    target: { type: "message", id: crypto.randomUUID() },
    details: { toUserId, requesterUserId },
  });

test("# People here: the workspace's people by name and handle, nobody blocked or from elsewhere; marked, only the DMs sent for the reader", async () => {
  f = await setup();
  const bruno = await member("Bruno Reis");
  const blocked = await member("Caio Blocked");
  await f.db.update(schema.users).set({ blockedAt: new Date() }).where(eq(schema.users.id, blocked.id));
  const elsewhere = await addUser(f.db, "Zeca");
  await createOrganization(f.db, elsewhere.id, { name: "Outra" });
  const { debora } = await deboraWrites();

  // Débora's own DM with the agent is hers: no one reading another run learns it is there.
  for (const knower of [f.owner.id, bruno.id, null]) {
    expect(peoplePrompt(await peopleHere(f.db, f.org.id, f.agent.id, knower))).toStartWith(
      "# People here\nPeople in this workspace: ana (@ana), Bruno Reis (@bruno), Débora Souza (@debora).\n",
    );
  }
  // The agent DMed her for ana: ana sees it, first; Bruno and a run nobody reads alone don't.
  await sentFor(f.owner.id, debora.id);
  const text = peoplePrompt(await peopleHere(f.db, f.org.id, f.agent.id, f.owner.id));
  expect(text).toStartWith(
    `# People here\nPeople in this workspace: Débora Souza (@debora; your DM, last written for this person ${today()}), ana (@ana), Bruno Reis (@bruno).\n`,
  );
  expect(text).toContain("Ask who only when more than one fits.");
  expect(text).not.toContain("Caio");
  expect(text).not.toContain("Zeca");
  // What was said in the DM never shows.
  expect(text).not.toContain("secreto");
  expect(peoplePrompt(await peopleHere(f.db, f.org.id, f.agent.id, bruno.id))).not.toContain("your DM");
  expect(peoplePrompt(await peopleHere(f.db, f.org.id, f.agent.id, null))).not.toContain("your DM");
  // Another agent sent her nothing.
  const other = await createAgent(
    f.db,
    f.owner.id,
    f.org.id,
    { name: "Ops", handle: "ops", role: "", instructions: "", credentialId: f.credential.id },
    { model: "claude-sonnet-5-5" },
  );
  expect(peoplePrompt(await peopleHere(f.db, f.org.id, other.id, f.owner.id))).not.toContain("your DM");
});

test("# People here past the cap: how many, the reader's DMs kept in, and send_dm for the rest", async () => {
  f = await setup();
  for (let i = 0; i < PEOPLE_IN_PROMPT + 5; i++) await member(`Person ${i}`);
  const { debora } = await deboraWrites();
  await sentFor(f.owner.id, debora.id);
  const people = await peopleHere(f.db, f.org.id, f.agent.id, f.owner.id);
  expect(people).toHaveLength(PEOPLE_IN_PROMPT);
  const text = peoplePrompt(people);
  expect(text).toContain(
    `${PEOPLE_IN_PROMPT} of the ${PEOPLE_IN_PROMPT + 7} people in this workspace: Débora Souza (@debora; your DM`,
  );
  expect(text).toContain("`send_dm` finds anyone else by name.");
  expect(text).not.toContain("Person 19");
});

test("findMember: a first name's other spellings and a unique start find one person; several are all answered", async () => {
  f = await setup();
  const debora = await member("Débora Souza");
  const bruno = await member("Bruno Reis");
  await member("Ana Lima");
  const ctx = { db: f.db, orgId: f.org.id };
  const ids = async (who: string) => (await findMember(ctx, who)).map((p) => p.userId);

  // A silent final h, accents, a whole name spelled another way, a start of 4 letters or more.
  expect(await ids("Deborah")).toEqual([debora.id]);
  expect(await ids("debora")).toEqual([debora.id]);
  expect(await ids("Deborah Souza")).toEqual([debora.id]);
  expect(await ids("Debo")).toEqual([debora.id]);
  expect(await ids("Brunno")).toEqual([bruno.id]);
  // Too short a start is nobody.
  expect(await ids("Deb")).toEqual([]);
  // Doubled letters: "Anna" is the owner "ana" and Ana Lima, so both come back and the agent asks.
  expect(await ids("Anna")).toHaveLength(2);
  // A start two first names share: both.
  await member("Bruna Dias");
  expect(await ids("Brun")).toHaveLength(2);
  // A first name someone has as written wins over another's spelling of it.
  const deborah = await member("Deborah Lima");
  expect(await ids("Deborah")).toEqual([deborah.id]);
  // An agent's name finds no person by a start or another spelling.
  await createAgent(
    f.db,
    f.owner.id,
    f.org.id,
    { name: "Lodi", handle: "lodi", role: "", instructions: "", credentialId: f.credential.id },
    { model: "claude-sonnet-5-5" },
  );
  await member("Lodiana Reis");
  expect(await ids("Lodi")).toEqual([]);
});

test("'before you contact her in her DM': the one person the agent DMed for the reader is who 'her' is, in their own DM alone", async () => {
  f = await setup({
    askAgent: true,
    chatTools: true,
    reply: (req: ModelRequest) => {
      const last = JSON.stringify(req.messages.at(-1)?.content);
      if (last.includes("tool_result")) return { chunks: ["Feito."] };
      if (last.includes("manda um oi pra Débora")) {
        return { chunks: [], toolUses: [{ name: "send_dm", input: { person: "Débora Souza", text: "Oi, Débora!" } }] };
      }
      if (!last.includes("DM dela")) return { chunks: ["ok"] };
      // The scripted model: "her" is the one person the block marks as DMed for this reader.
      const block = systemText(req.system).split("# People here\n")[1]?.split("\n")[0] ?? "";
      const partners = [...block.matchAll(/(?:: |, )([^,(]+) \(@[\w-]+; your DM/g)].map((m) => m[1]);
      if (partners.length !== 1) return { chunks: ["Quem?"] };
      return {
        chunks: [],
        toolUses: [{ name: "send_dm", input: { person: partners[0], text: "Vamos pensar juntos no plano?" } }],
      };
    },
  });
  await member("Bruno Reis");
  const { dm } = await deboraWrites();
  const own = await openPersonAgentDm(f.db, f.org.id, f.owner.id, f.agent.id);
  const say = async (channelId: string, body: string) => {
    await postPersonMessage({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, channelId, { body });
    await drainOutbox(f.db, f.handlers);
  };
  const bodies = async (channelId: string) =>
    (await f.db.select().from(schema.messages).where(eq(schema.messages.channelId, channelId))).map((m) => m.body);

  // Débora writing to the agent herself tells ana nothing: the agent asks who.
  await say(own.id, "antes de falar com ela na DM dela, pensa comigo no plano");
  expect(await bodies(own.id)).toContain("Quem?");
  await say(own.id, "manda um oi pra Débora");
  expect(await bodies(dm.id)).toContain("Oi, Débora!");
  // In a channel others read, whom ana had it DM stays hers.
  await say(f.general.id, "@dev antes de falar com ela na DM dela, pensa comigo no plano");
  expect(await bodies(f.general.id)).toContain("Quem?");
  await say(own.id, "antes de falar com ela na DM dela, pensa comigo no plano e manda um oi");
  expect(await bodies(dm.id)).toContain("Vamos pensar juntos no plano?");
});
