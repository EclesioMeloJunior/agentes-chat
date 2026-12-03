import { afterEach, beforeEach, expect, test } from "bun:test";
import { browser, createTestServer, seedOrg, signUp, type TestServer } from "./harness";

let t: TestServer;
beforeEach(async () => {
  t = await createTestServer();
});
afterEach(() => t.close());

test("GET …/recents: where I wrote, as the place it is; a session is needed", async () => {
  const owner = browser(t);
  await signUp(owner, "owner@example.com");
  const { orgId, channelId } = await seedOrg(owner);
  const api = (path: string, init?: Parameters<typeof owner>[1]) =>
    owner(`/api/app/organizations/${orgId}${path}`, init);

  const root = (await (
    await api(`/channels/${channelId}/messages`, { json: { body: "Fechamento do mês" } })
  ).json()) as {
    id: string;
  };
  await api(`/channels/${channelId}/messages`, { json: { body: "Já somei", threadId: root.id } });

  const res = await api("/recents?limit=5");
  expect(res.status).toBe(200);
  const { places } = (await res.json()) as { places: { kind: string; threadId: string | null; did: string }[] };
  expect(places[0]).toMatchObject({ kind: "thread", threadId: root.id, did: "wrote" });
  expect((await api("/recents?limit=500")).status).toBe(400);
  expect((await browser(t)(`/api/app/organizations/${orgId}/recents`)).status).toBe(401);
});
