import { afterEach, expect, test } from "bun:test";
import { MACHINE_PROTOCOL_VERSION, type ServerFrame } from "@agenteschat/adapters";
import { browser, createTestServer, pairComputer, seedOrg, signUp, type TestServer } from "./harness";

let t: TestServer;
afterEach(() => t.close());

const RUNNER = {
  hostname: "mac",
  os: "darwin",
  arch: "arm64",
  version: "0.5.0",
  protocol: MACHINE_PROTOCOL_VERSION,
  workspace: "/Users/w/agentes",
};

type Turn = Extract<ServerFrame, { type: "request"; op: "brain.turn" }>;

/** A connected runner that ends every brain turn at once and keeps what each one asked for. */
function fakeRunner() {
  const hub = t.engine.machineHub;
  const turns: Turn[] = [];
  const reply = (frame: unknown) => hub.message(conn, JSON.stringify(frame));
  const conn = hub.open({
    send(text: string) {
      const frame = JSON.parse(text) as ServerFrame;
      if (frame.type !== "request") return;
      setTimeout(() => {
        const ok = (data: unknown) => void reply({ type: "result", id: frame.id, ok: true, data });
        if (frame.op === "brain.turn") {
          turns.push(frame);
          const final = { type: "done", text: "ok", session: { id: frame.session.id } };
          return void reply({ type: "brain.done", runId: frame.runId }).then(() => ok({ runId: frame.runId, final }));
        }
        return ok({ size: 0 });
      }, 1);
    },
    close() {},
  });
  const executors = {
    claude: {
      version: "2.1.300 (Claude Code)",
      loggedIn: true,
      authMethod: "claude.ai",
      plan: "max",
      mcpServers: [
        { name: "notes", type: "stdio", needs: ["NOTES_TOKEN"], tools: ["delete_all", "search"] },
        { name: "tracker", type: "http" },
      ],
    },
  };
  return { turns, hello: (token: string) => reply({ type: "hello", token, ...RUNNER, exec: true, executors }) };
}

test("own MCP servers: whoever connected the computer picks them, and Claude Code's next turn there loads those", async () => {
  t = await createTestServer({ env: { ALLOW_SIGNUP: "true" } });
  const owner = browser(t);
  await signUp(owner, "owner@example.com");
  const { orgId, channelId, agentId } = await seedOrg(owner);
  const api = (path: string, init?: Parameters<typeof owner>[1]) =>
    owner(`/api/app/organizations/${orgId}${path}`, init);
  const paired = await pairComputer(t, api, { ...RUNNER, exec: true }, { name: "MacBook" });
  await api(`/agents/${agentId}/computer/target`, { method: "PUT", json: { machineId: paired.machineId } });
  const runner = fakeRunner();
  await runner.hello(paired.token);
  expect((await api(`/agents/${agentId}/brain`, { method: "PUT", json: { brain: "claude_code" } })).status).toBe(200);
  const view = async () => ((await (await api(`/agents/${agentId}/computer`)).json()) as { ownMcp: unknown }).ownMcp;
  const ask = async (body: string) => {
    await api(`/channels/${channelId}/messages`, { json: { body } });
    for (let i = 0; i < 5; i++) await t.drain();
    return runner.turns.at(-1);
  };

  expect(await view()).toMatchObject({
    on: false,
    blocked: null,
    canAdd: true,
    plan: null,
    servers: [
      { name: "notes", type: "stdio", needs: ["NOTES_TOKEN"], tools: ["delete_all", "search"], on: false, keys: [] },
      { name: "tracker", type: "http", on: false, keys: [], missing: [], hidden: [] },
    ],
  });
  const first = await ask("@dev oi");
  expect(first?.personalMcp).toBe(false);
  expect(first?.localMcp).toBeUndefined();

  // One server picked: the next turn loads that one only, by name, and never the owner's settings.
  const picked = await api(`/agents/${agentId}/computer/own-mcp`, {
    method: "PUT",
    json: { servers: [{ name: "notes" }] },
  });
  expect(picked.status).toBe(200);
  expect(await picked.json()).toMatchObject({ on: true, servers: [{ name: "notes", on: true }, { on: false }] });
  const second = await ask("@dev de novo");
  expect(second?.personalMcp).toBe(false);
  expect(second?.localMcp).toEqual({ servers: [{ name: "notes" }] });

  // A tool hidden from the agent goes with each turn, for the runner to deny (OWN_MCP_TOOLS_PROTOCOL).
  const hiding = await api(`/agents/${agentId}/computer/own-mcp`, {
    method: "PUT",
    json: { servers: [{ name: "notes", hidden: ["delete_all"] }] },
  });
  expect(hiding.status).toBe(200);
  expect(await hiding.json()).toMatchObject({ servers: [{ name: "notes", hidden: ["delete_all"] }, { hidden: [] }] });
  expect((await ask("@dev sem apagar"))?.localMcp).toEqual({ servers: [{ name: "notes", hidden: ["delete_all"] }] });

  // Every server: what the computer reports.
  expect((await api(`/agents/${agentId}/computer/own-mcp`, { method: "PUT", json: { on: true } })).status).toBe(200);
  expect((await ask("@dev mais uma"))?.localMcp).toEqual({ servers: [{ name: "notes" }, { name: "tracker" }] });
  // A server the computer doesn't have: the real cause and the way out.
  const unknown = await api(`/agents/${agentId}/computer/own-mcp`, {
    method: "PUT",
    json: { servers: [{ name: "mail" }] },
  });
  expect(unknown.status).toBe(400);
  expect(JSON.stringify(await unknown.json())).toContain("claude mcp add --scope user");
  expect(runner.turns).toHaveLength(4);

  // Same-origin only, as every change.
  const forged = await api(`/agents/${agentId}/computer/own-mcp`, {
    method: "PUT",
    json: { on: false },
    origin: "https://evil.example",
  });
  expect(forged.status).toBe(403);
});
