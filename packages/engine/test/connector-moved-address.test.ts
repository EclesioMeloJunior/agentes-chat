import { afterEach, describe, expect, test } from "bun:test";
import { eq, schema } from "@agenteschat/db";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { type CustomDeps, completeOAuth, connectCustomServer, type McpConnect, mcpSessionOver } from "../src";
import { type Fixture, setup } from "./fixtures";

/**
 * An MCP server's sign-in on a server whose address changed: `PUBLIC_URL` moved (to a tailnet's address, a domain),
 * or the desktop app turned reach on and its server answers at Tailscale's address beside its loopback one (ADR 0265
 * §5). A client registered with the old address is still used by the accounts connected before, which renew with it,
 * but a new sign-in must send a return address its client was registered with: a vendor refuses any other one at its
 * own page ("Not registered redirect_uri"), where nothing comes back to us.
 */

let f: Fixture | undefined;
afterEach(async () => {
  await f?.close();
  f = undefined;
});

const SERVER = "https://tickets.example.com/mcp";
const OLD = "https://agentes.example.com";
const TAILNET = "https://agentes.tailnet-example.ts.net";
const LOOPBACK = "http://127.0.0.1:4310";
const callback = (origin: string) => `${origin}/api/app/connectors/oauth/callback`;
/** The desktop app's addresses (ADR 0299), registered after these with every new client. */
const RELAY = ["http://127.0.0.1:47823", "http://localhost:47823"].map(callback);

const connect: McpConnect = async () => {
  const server = new McpServer({ name: "tickets", version: "1" });
  server.registerTool(
    "list_tickets",
    { description: "List open tickets", inputSchema: {}, annotations: { readOnlyHint: true } },
    async () => ({ content: [{ type: "text", text: "#1" }] }),
  );
  const [client, transport] = InMemoryTransport.createLinkedPair();
  await server.connect(transport);
  return mcpSessionOver(client);
};

/**
 * An MCP server behind OAuth with dynamic registration that keeps each client's return addresses and, as a vendor's
 * page does, refuses a sign-in that names another one. `closed()`: it registers nobody from then on.
 */
function vendor() {
  const clients = new Map<string, string[]>();
  let open = true;
  const http = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.toString() === SERVER && method === "POST") {
      return new Response("unauthorized", {
        status: 401,
        headers: {
          "www-authenticate":
            'Bearer resource_metadata="https://tickets.example.com/.well-known/oauth-protected-resource/mcp"',
        },
      });
    }
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
      return Response.json({ resource: SERVER, authorization_servers: ["https://auth.example.com"] });
    }
    if (url.toString() === "https://auth.example.com/.well-known/oauth-authorization-server") {
      return Response.json({
        issuer: "https://auth.example.com",
        authorization_endpoint: "https://auth.example.com/authorize",
        token_endpoint: "https://auth.example.com/token",
        registration_endpoint: "https://auth.example.com/register",
        code_challenge_methods_supported: ["S256"],
      });
    }
    if (url.toString() === "https://auth.example.com/register") {
      if (!open) return Response.json({ error: "access_denied" }, { status: 403 });
      const body = JSON.parse(String(init?.body)) as { redirect_uris: string[] };
      const id = `client-${clients.size + 1}`;
      clients.set(id, body.redirect_uris);
      return Response.json({ client_id: id }, { status: 201 });
    }
    if (url.pathname === "/token") {
      const form = new URLSearchParams(String(init?.body));
      const registered = clients.get(form.get("client_id") ?? "") ?? [];
      if (!registered.includes(form.get("redirect_uri") ?? "")) {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      return Response.json({ access_token: "at", refresh_token: "rt", expires_in: 3600 });
    }
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch;
  /** What the vendor's own authorization page says to a sign-in: null when it goes on to ask the person. */
  const authorize = (authorizeUrl: string) => {
    const url = new URL(authorizeUrl);
    const redirect = url.searchParams.get("redirect_uri") ?? "";
    const registered = clients.get(url.searchParams.get("client_id") ?? "");
    if (!registered) return "invalid_client";
    return registered.includes(redirect) ? null : `Not registered redirect_uri: ${redirect}`;
  };
  return { http, clients, authorize, closed: () => (open = false) };
}

/** The hosts that resolve to a public address: the MCP server and its authorization server. */
const PUBLIC_HOSTS = new Set(["tickets.example.com", "auth.example.com"]);

function depsOf(fx: Fixture, extra: Partial<CustomDeps>): CustomDeps {
  return {
    db: fx.db,
    keyWrappers: [fx.keyWrapper],
    publicUrl: OLD,
    resolveHost: async (host: string) => (PUBLIC_HOSTS.has(host) ? ["93.184.216.34"] : ["10.0.0.9"]),
    connect,
    ...extra,
  };
}

/**
 * Starts a sign-in with `deps` and, when the vendor's page lets it through, finishes it: the address the vendor was
 * told to return to, what its page said, and the connection made.
 */
async function signIn(fx: Fixture, deps: CustomDeps, auth: ReturnType<typeof vendor>) {
  const started = await connectCustomServer(deps, fx.owner.id, fx.org.id, { serverUrl: SERVER });
  if (started.status !== "oauth") throw new Error(`expected oauth, got ${started.status}`);
  const url = new URL(started.authorizeUrl);
  const refused = auth.authorize(started.authorizeUrl);
  const done = refused
    ? null
    : await completeOAuth(deps, { id: fx.owner.id }, { state: url.searchParams.get("state") ?? "", code: "code" });
  return {
    clientId: url.searchParams.get("client_id"),
    redirectUri: url.searchParams.get("redirect_uri"),
    via: "via" in started ? started.via : undefined,
    refused,
    connection: done?.connection ?? null,
  };
}

const clientsOf = (fx: Fixture) =>
  fx.db.select().from(schema.oauthClients).where(eq(schema.oauthClients.orgId, fx.org.id));

describe("an MCP server's sign-in after this server's address changed", () => {
  test("a client in use registered for the old address gets a new one; the old one keeps its accounts", async () => {
    f = await setup();
    const auth = vendor();
    const first = await signIn(f, depsOf(f, { http: auth.http }), auth);
    expect(first.refused).toBeNull();
    // PUBLIC_URL is the tailnet's now: the first account still renews with its client.
    const second = await signIn(f, depsOf(f, { http: auth.http, publicUrl: TAILNET }), auth);
    expect(second.refused).toBeNull();
    expect(second).toMatchObject({ clientId: "client-2", redirectUri: callback(TAILNET), via: undefined });
    expect(auth.clients.get("client-2")).toEqual([callback(TAILNET), ...RELAY]);
    const rows = await clientsOf(f);
    expect(rows.map((r) => [r.clientId, r.retiredAt !== null]).sort()).toEqual([
      ["client-1", true],
      ["client-2", false],
    ]);
    const byClient = new Map(rows.map((r) => [r.id, r.clientId]));
    expect(byClient.get(first.connection?.oauthClientId ?? "")).toBe("client-1");
    expect(byClient.get(second.connection?.oauthClientId ?? "")).toBe("client-2");
  });

  test("a client from before its return addresses were kept is registered again, never sent the new address", async () => {
    f = await setup();
    const auth = vendor();
    await signIn(f, depsOf(f, { http: auth.http }), auth);
    // Registered before `redirect_uris` was kept: the vendor knows only the old address's callback.
    await f.db.update(schema.oauthClients).set({ redirectUris: null });
    auth.clients.set("client-1", [callback(OLD)]);
    const again = await signIn(f, depsOf(f, { http: auth.http, publicUrl: TAILNET }), auth);
    expect(again.refused).toBeNull();
    expect(again).toMatchObject({ clientId: "client-2", redirectUri: callback(TAILNET) });
  });

  test("the same address keeps its client: nothing is registered again", async () => {
    f = await setup();
    const auth = vendor();
    await signIn(f, depsOf(f, { http: auth.http, publicUrl: TAILNET }), auth);
    const again = await signIn(f, depsOf(f, { http: auth.http, publicUrl: TAILNET }), auth);
    expect(again).toMatchObject({ clientId: "client-1", redirectUri: callback(TAILNET), refused: null });
    expect([...auth.clients.keys()]).toEqual(["client-1"]);
  });

  test("a vendor that registers nobody now: the sign-in goes on with the client it has, through the computer", async () => {
    f = await setup();
    const auth = vendor();
    await signIn(f, depsOf(f, { http: auth.http }), auth);
    auth.closed();
    const again = await signIn(f, depsOf(f, { http: auth.http, publicUrl: TAILNET }), auth);
    expect(again).toMatchObject({ clientId: "client-1", redirectUri: RELAY[0], via: "computer", refused: null });
    const rows = await clientsOf(f);
    expect(rows.map((r) => [r.clientId, r.retiredAt])).toEqual([["client-1", null]]);
  });
});

describe("the desktop app's server once reach is on (ADR 0265 §5)", () => {
  test("its window's sign-in comes back to the loopback origin its client was registered with", async () => {
    f = await setup();
    const auth = vendor();
    // Reach off: PUBLIC_URL is the loopback origin itself.
    await signIn(f, depsOf(f, { http: auth.http, publicUrl: LOOPBACK }), auth);
    const reach = { http: auth.http, publicUrl: TAILNET, loopbackUrl: LOOPBACK };
    const window = await signIn(f, depsOf(f, { ...reach, atLoopback: true }), auth);
    expect(window).toMatchObject({ clientId: "client-1", redirectUri: callback(LOOPBACK), via: undefined });
    expect(window.refused).toBeNull();
    // The phone, at Tailscale's address: a client registered for it, which the window's sign-ins then use too.
    const phone = await signIn(f, depsOf(f, { ...reach, atLoopback: false }), auth);
    expect(phone).toMatchObject({ clientId: "client-2", redirectUri: callback(TAILNET), refused: null });
    expect(auth.clients.get("client-2")).toEqual([callback(TAILNET), callback(LOOPBACK), ...RELAY]);
    const later = await signIn(f, depsOf(f, { ...reach, atLoopback: true }), auth);
    expect(later).toMatchObject({ clientId: "client-2", redirectUri: callback(LOOPBACK), refused: null });
  });

  test("an admin's own app returns to PUBLIC_URL's callback, the one they registered, even at the loopback origin", async () => {
    f = await setup();
    const auth = vendor();
    const reach = { http: auth.http, publicUrl: TAILNET, loopbackUrl: LOOPBACK };
    await signIn(f, depsOf(f, reach), auth);
    // An admin's own app saved over our registration (`setOwnOAuthClient` keeps the row): registered with the address
    // the dialog showed them, PUBLIC_URL's callback alone.
    await f.db.update(schema.oauthClients).set({ providedByPerson: true, clientId: "own-app" });
    auth.clients.set("own-app", [callback(TAILNET)]);
    const window = await signIn(f, depsOf(f, { ...reach, atLoopback: true }), auth);
    expect(window).toMatchObject({ clientId: "own-app", redirectUri: callback(TAILNET), refused: null });
  });
});
