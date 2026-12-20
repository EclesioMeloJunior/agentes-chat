import { afterEach, expect, test } from "bun:test";
import { MACHINE_PROTOCOL_VERSION } from "@agenteschat/adapters";
import { eq, schema } from "@agenteschat/db";
import { browser, createTestServer, joinByInvitation, pairComputer, seedOrg, signUp, type TestServer } from "./harness";

/**
 * ADR 0059, addendum 2026-12-08: `POST …/ai-accounts/{id}/release` takes agents off an account, a preview first
 * saying where each goes, as removing the account would.
 */

let t: TestServer;
afterEach(() => t.close());

const RUNNER = {
  hostname: "mac",
  os: "darwin",
  arch: "arm64",
  version: "0.9.0",
  protocol: MACHINE_PROTOCOL_VERSION,
  workspace: "/Users/w/agentes",
};

const FIRST = "0193ffff-0000-4000-8000-00000000d001";
const SECOND = "0193ffff-0000-4000-8000-00000000d002";

type Result = {
  agentId: string;
  status: string;
  reason?: string;
  to?: { kind: string; accountId?: string; name?: string };
};

async function workspace() {
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true" }, reply: () => ({ chunks: ["ok"] }) });
  const owner = browser(t);
  await signUp(owner, "walter@example.com");
  const seeded = await seedOrg(owner);
  const as = (b: ReturnType<typeof browser>) => (path: string, init?: Parameters<typeof owner>[1]) =>
    b(`/api/app/organizations/${seeded.orgId}${path}`, init);
  const member = browser(t);
  await signUp(member, "joao@example.com");
  await joinByInvitation(t, owner, seeded.orgId, "joao@example.com", { role: "member", as: member });
  const api = as(owner);
  const mac = await pairComputer(t, api, { ...RUNNER, exec: true }, { name: "mac" });
  const [walter] = await t.db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, "walter@example.com"));
  for (const [id, minute] of [
    [FIRST, 0],
    [SECOND, 1],
  ] as const)
    await t.db.insert(schema.machineAccounts).values({
      id,
      orgId: seeded.orgId,
      machineId: mac.machineId,
      kind: "claude_code",
      label: `Conta ${id.slice(-4)}`,
      status: "active",
      createdBy: walter?.id ?? "",
      shared: true,
      createdAt: new Date(Date.UTC(2026, 10, 1, 12, minute)),
    });
  await t.db
    .update(schema.agents)
    .set({ brain: "claude_code", brainAccountId: FIRST, machineId: mac.machineId })
    .where(eq(schema.agents.id, seeded.agentId));
  return { ...seeded, api, asJoao: as(member) };
}

const release = async (
  call: (path: string, init?: { json?: unknown }) => Promise<Response>,
  account: string,
  json: unknown,
) => {
  const res = await call(`/ai-accounts/${account}/release`, { json });
  return { status: res.status, body: (await res.json()) as { results?: Result[]; error?: { code?: string } } };
};

test("a preview names the next account and changes nothing; then the agent moves to it", async () => {
  const { api, agentId } = await workspace();
  const preview = await release(api, FIRST, { agentIds: [agentId], preview: true });
  expect(preview.status).toBe(200);
  expect(preview.body.results).toEqual([
    { agentId, status: "moved", to: { kind: "account", accountId: SECOND, name: "Conta d002" } },
  ]);
  const before = await t.db.select().from(schema.agents).where(eq(schema.agents.id, agentId));
  expect(before[0]?.brainAccountId).toBe(FIRST);
  const done = await release(api, FIRST, { agentIds: [agentId] });
  expect(done.body.results?.map((r) => [r.status, r.to?.accountId])).toEqual([["moved", SECOND]]);
  const after = await t.db.select().from(schema.agents).where(eq(schema.agents.id, agentId));
  expect(after[0]?.brainAccountId).toBe(SECOND);
});

test("someone who manages neither the account nor the agent moves nothing; a wrong account is not found", async () => {
  const { api, asJoao, agentId } = await workspace();
  const refused = await release(asJoao, FIRST, { agentIds: [agentId] });
  expect(refused.body.results).toEqual([{ agentId, status: "skipped", reason: "not_allowed" }]);
  const missing = await release(api, "0193ffff-0000-4000-8000-00000000dfff", { agentIds: [agentId] });
  expect(missing.status).toBe(404);
  const bad = await release(api, FIRST, { agentIds: ["not-an-id"] });
  expect(bad.status).toBe(400);
});
