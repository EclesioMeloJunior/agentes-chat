import { afterAll, beforeAll, expect, test } from "bun:test";
import { BOOT_PARTS } from "../src/routes/app/boot";
import { browser, createTestServer, seedOrg, signUp, type TestServer } from "./harness";

let t: TestServer;
beforeAll(async () => {
  t = await createTestServer();
});
afterAll(async () => {
  await t.close();
});

type Boot = { parts: Record<string, { status: number; body: unknown }> };

test("a workspace's first screen in one read: each part exactly what its own route answers", async () => {
  const b = browser(t);
  await signUp(b, "boot@example.com");
  const { orgId } = await seedOrg(b);
  const res = await b(`/api/app/organizations/${orgId}/boot`, { headers: { "accept-encoding": "gzip" } });
  expect(res.status).toBe(200);
  // Large enough to go gzipped, like any other list.
  expect(res.headers.get("content-encoding")).toBe("gzip");
  const boot = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await res.arrayBuffer())))) as Boot;
  expect(Object.keys(boot.parts).sort()).toEqual(Object.keys(BOOT_PARTS).sort());
  for (const [name, part] of Object.entries(boot.parts))
    expect({ name, status: part.status }).toEqual({ name, status: 200 });
  // The same bodies as their routes (the ones that hold no clock).
  for (const name of [
    "channels",
    "dms",
    "agents",
    "formerAgents",
    "members",
    "roles",
    "sidebarView",
    "approvals",
  ] as const) {
    const own = await b(`/api/app/organizations/${orgId}${BOOT_PARTS[name]}`);
    expect({ name, body: boot.parts[name]?.body }).toEqual({ name, body: await own.json() });
  }
  const channels = boot.parts.channels?.body as { channels: unknown[] } | undefined;
  expect(channels?.channels.length).toBeGreaterThan(0);
});

test("only the parts asked for; unknown names are left out", async () => {
  const b = browser(t);
  const signedIn = await b("/api/auth/sign-in/email", {
    json: { email: "boot@example.com", password: "correct horse battery" },
  });
  expect(signedIn.status).toBe(200);
  const orgs = (await (await b("/api/app/me")).json()) as { organizations: { id: string }[] };
  const orgId = orgs.organizations[0]?.id as string;
  const res = await b(`/api/app/organizations/${orgId}/boot?parts=dms,channels,nothing`);
  expect(res.status).toBe(200);
  const boot = (await res.json()) as Boot;
  expect(Object.keys(boot.parts).sort()).toEqual(["channels", "dms"]);
});

test("nobody signed in, or a workspace one isn't in, gets one refusal", async () => {
  const owner = browser(t);
  await owner("/api/auth/sign-in/email", { json: { email: "boot@example.com", password: "correct horse battery" } });
  const orgs = (await (await owner("/api/app/me")).json()) as { organizations: { id: string }[] };
  const orgId = orgs.organizations[0]?.id as string;
  expect((await t.app.request(`/api/app/organizations/${orgId}/boot`)).status).toBe(401);
  const unknown = await owner("/api/app/organizations/00000000-0000-4000-8000-000000000000/boot");
  expect(unknown.status).toBe(404);
});
