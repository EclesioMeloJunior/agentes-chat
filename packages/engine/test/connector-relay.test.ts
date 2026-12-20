import { afterEach, describe, expect, test } from "bun:test";
import type { PubSub, RealtimeEvent } from "@agenteschat/adapters";
import { eq, schema } from "@agenteschat/db";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  type CustomDeps,
  completeOAuth,
  connectCustomServer,
  connectorListing,
  type McpConnect,
  mcpSessionOver,
  NotFoundError,
  openOnComputer,
  pendingRelay,
  RELAY_TAB_RETURN,
  relayArmAgain,
  relayReady,
  sha256,
  ValidationError,
} from "../src";
import { addMember, type Fixture, setup } from "./fixtures";

/**
 * A sign-in through the computer (ADR 0299): vendors that send sign-ins back only to an app on the person's computer
 * return to the desktop app's fixed loopback address, registered with every new client from the start.
 */

let f: Fixture | undefined;
afterEach(async () => {
  await f?.close();
  f = undefined;
});

const SERVER = "https://tickets.example.com/mcp";
const PUBLIC = "https://chat.example.com";
const CALLBACK = `${PUBLIC}/api/app/connectors/oauth/callback`;
const RELAY = "http://127.0.0.1:47823/api/app/connectors/oauth/callback";
const RELAY_LOCALHOST = "http://localhost:47823/api/app/connectors/oauth/callback";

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
 * An MCP server behind OAuth at `serverUrl`, its sign-in at auth.example.com. `register`: how its registration answers
 * the return addresses asked (`any`, `noHttps`: only apps on a computer, `httpsOnly`: no http address, refused with
 * `status`, `shared`: one default client for everyone whatever it's asked, `none`: no one).
 */
function authServer(register: "any" | "noHttps" | "httpsOnly" | "shared" | "none", serverUrl = SERVER, status = 400) {
  const seen = { registered: [] as string[][], tokenRedirects: [] as (string | null)[] };
  const http = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.toString() === serverUrl && method === "POST") {
      return new Response("unauthorized", {
        status: 401,
        headers: {
          "www-authenticate": `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource"`,
        },
      });
    }
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
      return Response.json({ resource: serverUrl, authorization_servers: ["https://auth.example.com"] });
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
      const body = JSON.parse(String(init?.body)) as { redirect_uris: string[] };
      seen.registered.push(body.redirect_uris);
      const refused =
        register === "none" ||
        (register === "noHttps" && body.redirect_uris.some((u) => u.startsWith("https:"))) ||
        (register === "httpsOnly" && body.redirect_uris.some((u) => u.startsWith("http:")));
      if (refused) {
        return Response.json({ error: "invalid_redirect_uri" }, { status: register === "none" ? 403 : status });
      }
      const clientId = register === "shared" ? "shared-default-client" : `client-${seen.registered.length}`;
      return Response.json({ client_id: clientId, redirect_uris: body.redirect_uris }, { status: 201 });
    }
    if (url.pathname === "/token") {
      seen.tokenRedirects.push(new URLSearchParams(String(init?.body)).get("redirect_uri"));
      return Response.json({ access_token: "fake-at", refresh_token: "fake-rt", expires_in: 3600 });
    }
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch;
  return { http, seen };
}

function heard() {
  const published: { topic: string; event: RealtimeEvent }[] = [];
  const pubsub: PubSub = {
    publish: async (topic, event) => void published.push({ topic, event }),
    subscribe: () => () => {},
  };
  return { pubsub, published };
}

function depsOf(fx: Fixture, http: typeof fetch, pubsub?: PubSub): CustomDeps {
  return {
    db: fx.db,
    keyWrappers: [fx.keyWrapper],
    publicUrl: PUBLIC,
    resolveHost: async () => ["93.184.216.34"],
    connect,
    http,
    ...(pubsub ? { pubsub } : {}),
  };
}

const stateOf = (authorizeUrl: string) => new URL(authorizeUrl).searchParams.get("state") ?? "";

describe("a sign-in through the computer", () => {
  test("asked for: it returns to the desktop app's address, announced by its state's hash, and the code is traded with it", async () => {
    f = await setup();
    const auth = authServer("any");
    const { pubsub, published } = heard();
    const deps = depsOf(f, auth.http, pubsub);
    const started = await connectCustomServer(deps, f.owner.id, f.org.id, {
      serverUrl: SERVER,
      returnTo: `/org/${f.org.id}/connectors`,
      viaComputer: true,
    });
    if (started.status !== "oauth") throw new Error(`expected oauth, got ${started.status}`);
    expect(started.via).toBe("computer");
    const url = new URL(started.authorizeUrl);
    expect(url.searchParams.get("redirect_uri")).toBe(RELAY);
    // Registered from the start with both spellings, beside the https callback.
    expect(auth.seen.registered).toEqual([[CALLBACK, RELAY, RELAY_LOCALHOST]]);
    const [row] = await f.db.select().from(schema.oauthStates).where(eq(schema.oauthStates.orgId, f.org.id));
    // A web page's sign-in lands in its own tab on the small page; the dialog that started it hears the end.
    expect(row).toMatchObject({ id: started.pendingId, redirectUri: RELAY, returnTo: RELAY_TAB_RETURN });
    const state = stateOf(started.authorizeUrl);
    expect(published).toEqual([
      {
        topic: `person:${f.owner.id}`,
        event: {
          type: "connector.relay.arm",
          pendingId: started.pendingId,
          stateHash: sha256(state),
          expiresAt: row?.expiresAt.toISOString(),
          name: "tickets.example.com",
        },
      },
    ]);
    // Only its hash went out: never the state.
    expect(JSON.stringify(published)).not.toContain(state);
    await completeOAuth(deps, { id: f.owner.id }, { state, code: "fake-code" });
    expect(auth.seen.tokenRedirects).toEqual([RELAY]);
  });

  test("a server that takes no https return gets a client for the computer alone, which every later sign-in uses", async () => {
    f = await setup();
    const auth = authServer("noHttps");
    const deps = depsOf(f, auth.http);
    // Not asked for: refused, as any registration that won't take us.
    const plain = await connectCustomServer(deps, f.owner.id, f.org.id, { serverUrl: SERVER });
    expect(plain).toMatchObject({ status: "needs_key", reason: "not_approved" });
    const asked = await connectCustomServer(deps, f.owner.id, f.org.id, { serverUrl: SERVER, viaComputer: true });
    if (asked.status !== "oauth") throw new Error(`expected oauth, got ${asked.status}`);
    expect(asked.via).toBe("computer");
    expect(auth.seen.registered.slice(2)).toEqual([
      [CALLBACK, RELAY, RELAY_LOCALHOST],
      [CALLBACK],
      [RELAY, RELAY_LOCALHOST],
    ]);
    const [client] = await f.db.select().from(schema.oauthClients).where(eq(schema.oauthClients.orgId, f.org.id));
    expect(client?.redirectUris).toEqual([RELAY, RELAY_LOCALHOST]);
    await completeOAuth(deps, { id: f.owner.id }, { state: stateOf(asked.authorizeUrl), code: "fake-code" });
    // In use now: another account's sign-in, not asked to, still goes through the computer, and a desktop window's
    // keeps its own return (the app's window finishes it).
    const again = await connectCustomServer(deps, f.owner.id, f.org.id, { serverUrl: SERVER, returnTo: "desktop:/x" });
    if (again.status !== "oauth" || !again.pendingId) throw new Error("expected a sign-in through the computer");
    expect((await pendingRelay(deps, f.owner.id, again.pendingId)).returnTo).toBe("desktop:/x");
    expect(auth.seen.registered).toHaveLength(5);
  });

  test("a server that refuses the loopback addresses with any 4xx still registers with the https callback alone", async () => {
    for (const status of [401, 403, 422]) {
      f = await setup();
      const auth = authServer("httpsOnly", SERVER, status);
      const started = await connectCustomServer(depsOf(f, auth.http), f.owner.id, f.org.id, { serverUrl: SERVER });
      if (started.status !== "oauth") throw new Error(`${status}: expected oauth, got ${started.status}`);
      expect(started.via).toBeUndefined();
      expect(auth.seen.registered).toEqual([[CALLBACK, RELAY, RELAY_LOCALHOST], [CALLBACK]]);
      expect(new URL(started.authorizeUrl).searchParams.get("redirect_uri")).toBe(CALLBACK);
      await f.close();
      f = undefined;
    }
  });

  test("a vendor that lists the AI apps it lets in (HeyGen) is said plainly unless the person asks for the computer", async () => {
    f = await setup();
    const heygen = "https://mcp.heygen.com/mcp/v1/";
    const auth = authServer("shared", heygen);
    const deps = depsOf(f, auth.http);
    const plain = await connectCustomServer(deps, f.owner.id, f.org.id, { serverUrl: heygen }).catch((e: unknown) => e);
    expect(plain).toMatchObject({ code: "connector.closed_to_gateways", params: { name: "HeyGen" } });
    expect(auth.seen.registered).toEqual([]);
    // Asked for: one shared client, its consent page checks the return, so it goes through the computer.
    const asked = await connectCustomServer(deps, f.owner.id, f.org.id, { serverUrl: heygen, viaComputer: true });
    if (asked.status !== "oauth") throw new Error(`expected oauth, got ${asked.status}`);
    expect(asked.via).toBe("computer");
    const url = new URL(asked.authorizeUrl);
    expect(url.searchParams.get("client_id")).toBe("shared-default-client");
    expect(url.searchParams.get("redirect_uri")).toBe(RELAY);
  });

  test("a known vendor that refuses every registration is said plainly, with its name", async () => {
    f = await setup();
    const heygen = "https://mcp.heygen.com/mcp/v1/";
    const auth = authServer("none", heygen);
    const refused = await connectCustomServer(depsOf(f, auth.http), f.owner.id, f.org.id, {
      serverUrl: heygen,
      viaComputer: true,
    }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ValidationError);
    expect(refused).toMatchObject({ code: "connector.closed_to_gateways", params: { name: "HeyGen" } });
  });

  test("a client in use from before is never registered again: no computer's way there, said as not approved", async () => {
    f = await setup();
    const auth = authServer("any");
    const deps = depsOf(f, auth.http);
    const [client] = await f.db
      .insert(schema.oauthClients)
      .values({
        orgId: f.org.id,
        issuer: "https://auth.example.com",
        authorizationEndpoint: "https://auth.example.com/authorize",
        tokenEndpoint: "https://auth.example.com/token",
        clientId: "old-client",
        tokenAuthMethod: "none",
        redirectUris: [CALLBACK],
      })
      .returning();
    await f.db.insert(schema.connectorConnections).values({
      orgId: f.org.id,
      connector: "custom",
      label: "Tickets",
      serverUrl: SERVER,
      authType: "oauth",
      toolPrefix: "tickets",
      oauthClientId: client?.id,
    });
    const started = await connectCustomServer(deps, f.owner.id, f.org.id, { serverUrl: SERVER, viaComputer: true });
    expect(started).toEqual({ status: "needs_key", reason: "not_approved" });
    expect(auth.seen.registered).toEqual([]);
  });

  test("its sign-in is its own person's: ready and open check whose it is; open takes only its own page", async () => {
    f = await setup();
    const auth = authServer("any");
    const { pubsub, published } = heard();
    const deps = depsOf(f, auth.http, pubsub);
    const started = await connectCustomServer(deps, f.owner.id, f.org.id, {
      serverUrl: SERVER,
      returnTo: "app:connectors",
      viaComputer: true,
    });
    if (started.status !== "oauth" || !started.pendingId) throw new Error("expected a sign-in through the computer");
    const pendingId = started.pendingId;
    const member = await addMember(f.db, f.org.id, "admin", "bruno");
    const ready = { pendingId, device: "Example Mac", deviceId: "0".repeat(32) };

    // Someone else's reads as gone, saying nothing of whose it is.
    const other = await relayReady(deps, member.id, ready).catch((e: unknown) => e);
    expect(other).toBeInstanceOf(NotFoundError);
    expect(other).toMatchObject({ code: "connector.relay_gone" });
    await relayReady(deps, f.owner.id, ready);
    expect(published.at(-1)).toEqual({
      topic: `person:${f.owner.id}`,
      event: { type: "connector.relay.ready", ...ready },
    });

    // Told again, for a desktop app opened after it started: only its own person, in its own workspace.
    const arms = () => published.filter((p) => p.event.type === "connector.relay.arm");
    const first = arms()[0]?.event;
    expect(await relayArmAgain(deps, member.id, f.org.id, pendingId).catch((e: unknown) => e)).toBeInstanceOf(
      NotFoundError,
    );
    expect(
      await relayArmAgain(deps, f.owner.id, crypto.randomUUID(), pendingId).catch((e: unknown) => e),
    ).toBeInstanceOf(NotFoundError);
    await relayArmAgain(deps, f.owner.id, f.org.id, pendingId);
    expect(arms()).toHaveLength(2);
    expect(arms()[1]?.event).toEqual(first);

    const wrong = new URL(started.authorizeUrl);
    wrong.searchParams.set("state", "another-state");
    for (const authorizeUrl of [
      wrong.toString(),
      started.authorizeUrl.replace("auth.example.com", "evil.example.com"),
    ]) {
      const refused = await openOnComputer(deps, f.owner.id, f.org.id, {
        pendingId,
        authorizeUrl,
        deviceId: ready.deviceId,
      }).catch((e: unknown) => e);
      expect(refused).toMatchObject({ code: "connector.relay_url" });
    }
    const elsewhere = await openOnComputer(deps, member.id, f.org.id, {
      pendingId,
      authorizeUrl: started.authorizeUrl,
      deviceId: ready.deviceId,
    }).catch((e: unknown) => e);
    expect(elsewhere).toBeInstanceOf(NotFoundError);

    await openOnComputer(deps, f.owner.id, f.org.id, {
      pendingId,
      authorizeUrl: started.authorizeUrl,
      deviceId: ready.deviceId,
    });
    expect(published.at(-1)?.event).toMatchObject({
      type: "connector.relay.open",
      pendingId,
      deviceId: ready.deviceId,
      authorizeUrl: started.authorizeUrl,
    });
    // The phone's sign-in now finishes in the desktop app's window, whose browser has no session of ours.
    expect((await pendingRelay(deps, f.owner.id, pendingId)).returnTo).toBe(`desktop:/org/${f.org.id}/connectors`);

    // Used, it's gone.
    await completeOAuth(deps, { id: f.owner.id }, { state: stateOf(started.authorizeUrl), code: "fake-code" });
    expect(await pendingRelay(deps, f.owner.id, pendingId).catch((e: unknown) => e)).toBeInstanceOf(NotFoundError);
  });
});

test("the store: a preset that signs in through the computer stays soon until a real sign-in proves it", () => {
  const listed = (composio: boolean) =>
    connectorListing({ oauthApps: {}, composio: composio ? ({} as never) : null }).find((e) => e.id === "canva");
  expect(listed(false)).toMatchObject({ soon: true });
  expect(listed(false)?.viaComputer).toBeUndefined();
  // Composio's own app needs no app on a computer.
  expect(listed(true)).toMatchObject({ available: true, via: "composio" });
  expect(connectorListing({ oauthApps: {} }).find((e) => e.id === "gamma")).toMatchObject({ soon: true });
  expect(connectorListing({ oauthApps: {} }).find((e) => e.id === "meta-ads")?.viaComputer).toBeUndefined();
});
