import { afterEach, beforeEach, expect, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import { writeNotebook } from "@agenteschat/engine";
import { browser, createTestServer, joinByInvitation, seedOrg, signUp, type TestServer } from "./harness";

let t: TestServer;
beforeEach(async () => {
  t = await createTestServer({ reply: () => ({ chunks: ["ok"] }) });
});
afterEach(() => t.close());

test("the notebook over the API: the shared page for who edits the agent, each person's own page for them alone", async () => {
  const owner = browser(t);
  await signUp(owner, "owner@example.com");
  const { orgId, agentId } = await seedOrg(owner);
  const bia = await joinByInvitation(t, owner, orgId, "bia@example.com");
  const [biaRow] = await t.db.select().from(schema.users).where(eq(schema.users.email, "bia@example.com"));
  if (!biaRow) throw new Error("no member");
  await writeNotebook(t.db, { orgId, agentId, userId: null, content: "Next: the quarterly report." });
  await writeNotebook(t.db, { orgId, agentId, userId: biaRow.id, content: "Bia prefers short answers." });
  const path = `/api/app/organizations/${orgId}/agents/${agentId}/notebook`;

  const mine = await (await owner(path)).json();
  expect(mine).toMatchObject({
    shared: { content: "Next: the quarterly report.", fromOutside: false, by: { kind: "agent" } },
    mine: { content: "", updatedAt: null, by: null },
  });
  const hers = await (await bia(path)).json();
  expect(hers).toMatchObject({ shared: null, mine: { content: "Bia prefers short answers." } });

  expect((await bia(path, { method: "PUT", json: { page: "shared", content: "Mine now." } })).status).toBe(403);
  const own = await bia(path, { method: "PUT", json: { page: "mine", content: "Bia prefers bullet points." } });
  expect(await own.json()).toMatchObject({ content: "Bia prefers bullet points.", by: { kind: "person" } });
  const edited = await owner(path, { method: "PUT", json: { page: "shared", content: "Next: the yearly plan." } });
  expect(edited.status).toBe(200);
  expect(((await (await owner(path)).json()) as { shared: { content: string } }).shared.content).toBe(
    "Next: the yearly plan.",
  );
  const tooLong = await owner(path, { method: "PUT", json: { page: "shared", content: "x".repeat(8001) } });
  expect(tooLong.status).toBe(400);
});
