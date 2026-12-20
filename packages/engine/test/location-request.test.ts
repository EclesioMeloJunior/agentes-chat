import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { schema } from "@agenteschat/db";
import type { ModelRequest } from "@agenteschat/providers";
import {
  addChannelMember,
  dismissQuestion,
  drainOutbox,
  ForbiddenError,
  listMessages,
  locationAnswer,
  openDm,
  postPersonMessage,
  shareLocation,
  ValidationError,
} from "../src";
import { addMember, type Fixture, setup } from "./fixtures";

// The first test pays for migrating the PGlite template.
setDefaultTimeout(30_000);

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const lastText = (req: ModelRequest) => JSON.stringify(req.messages.at(-1)?.content);

const ASK = "Can you share your location? Then I'll find restaurants open near you.";

/** Asks for the location on "near here"; once the request closes, says what it read. */
const reply = (req: ModelRequest) => {
  const last = lastText(req);
  if (last.includes("tool_result")) return { chunks: [`Read: ${last.slice(0, 600)}`] };
  if (last.includes("near here")) return { chunks: [], toolUses: [{ name: "ask_location", input: { message: ASK } }] };
  return { chunks: ["Ok."] };
};

const post = (body: string, channelId: string) =>
  postPersonMessage({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, channelId, { body });

const runs = () => f.db.select().from(schema.agentRuns);
const questions = () => f.db.select().from(schema.agentQuestions);

const POINT = { latitude: -23.5571, longitude: -46.68664, accuracy: 31.6 };

describe("ask_location", () => {
  test("in a DM: only the asker shares; the agent reads the point, the card only the place", async () => {
    f = await setup({ askLocation: true, reply });
    const dm = await openDm(f.db, f.owner.id, f.org.id, { agentId: f.agent.id });
    await post("a good restaurant open near here?", dm.id);
    await drainOutbox(f.db, f.handlers);

    expect((await runs())[0]?.status).toBe("waiting_input");
    const [q] = await questions();
    expect(q).toMatchObject({ kind: "location", text: ASK, choices: null, requestedForUserId: f.owner.id });
    const card = (await listMessages(f.db, f.owner.id, f.org.id, dm.id)).find((m) => m.id === q?.messageId);
    expect(card?.body).toBe(ASK);
    expect(card?.meta.question).toMatchObject({ kind: "location", status: "open", answer: null });

    const bia = await addMember(f.db, f.org.id, "member", "Bia Teste");
    await expect(shareLocation({ db: f.db }, bia.id, f.org.id, q?.id ?? "", POINT)).rejects.toThrow();
    await expect(
      shareLocation({ db: f.db }, f.owner.id, f.org.id, q?.id ?? "", { ...POINT, latitude: 123 }),
    ).rejects.toBeInstanceOf(ValidationError);

    const shared = await shareLocation({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, q?.id ?? "", {
      ...POINT,
      address: 'Rua das Laranjeiras, 230,\n Vila Madalena, "São Paulo"',
    });
    // The card: the place, never the point.
    expect(shared).toMatchObject({
      status: "answered",
      answer: null,
      kind: "location",
      sharedLocation: { address: "Rua das Laranjeiras, 230, Vila Madalena, São Paulo", approximate: false },
    });
    await drainOutbox(f.db, f.handlers);

    expect((await runs())[0]?.status).toBe("done");
    const told = lastText(f.provider.calls.at(-1)?.request as ModelRequest);
    expect(told).toContain("latitude -23.55710, longitude -46.68664, accurate to about 32 m");
    expect(told).toContain("Rua das Laranjeiras, 230, Vila Madalena, São Paulo");
    expect(told).toContain("don't save it to memory");
    const after = (await listMessages(f.db, f.owner.id, f.org.id, dm.id)).find((m) => m.id === q?.messageId);
    expect(JSON.stringify(after?.meta)).not.toContain("-23.557");
  });

  test("in a channel the card keeps no place, and someone else can't share for the asker", async () => {
    f = await setup({ askLocation: true, reply });
    const bia = await addMember(f.db, f.org.id, "member", "Bia Teste");
    await addChannelMember(f.db, f.owner.id, f.org.id, f.general.id, { userId: bia.id });
    await post("@dev a good restaurant open near here?", f.general.id);
    await drainOutbox(f.db, f.handlers);
    const [q] = await questions();
    expect(q?.requestedForUserId).toBe(f.owner.id);
    await expect(shareLocation({ db: f.db }, bia.id, f.org.id, q?.id ?? "", POINT)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    const shared = await shareLocation({ db: f.db }, f.owner.id, f.org.id, q?.id ?? "", {
      ...POINT,
      address: "Rua das Laranjeiras, 230",
      approximate: true,
    });
    expect(shared.sharedLocation).toEqual({ address: null, approximate: true });
    await drainOutbox(f.db, f.handlers);
    const told = lastText(f.provider.calls.at(-1)?.request as ModelRequest);
    // The agent still reads the place its phone named, and that the point is approximate.
    expect(told).toContain("Rua das Laranjeiras, 230");
    expect(told).toContain("approximate");
  });

  test("declined: the run goes on without it and is told not to ask again", async () => {
    f = await setup({ askLocation: true, reply });
    const dm = await openDm(f.db, f.owner.id, f.org.id, { agentId: f.agent.id });
    await post("a good restaurant open near here?", dm.id);
    await drainOutbox(f.db, f.handlers);
    const [q] = await questions();
    await dismissQuestion({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, q?.id ?? "");
    await drainOutbox(f.db, f.handlers);
    expect((await runs())[0]?.status).toBe("done");
    expect(lastText(f.provider.calls.at(-1)?.request as ModelRequest)).toContain("declined to share their location");
  });

  test("what the agent reads names the accuracy and leaves out a place the device didn't name", () => {
    expect(locationAnswer({ latitude: 1.234567, longitude: -2.5, accuracy: 0.2 }, null)).toBe(
      "latitude 1.23457, longitude -2.50000, accurate to about 1 m.",
    );
  });
});
