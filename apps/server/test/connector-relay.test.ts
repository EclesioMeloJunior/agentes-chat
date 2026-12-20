import { afterEach, expect, test } from "bun:test";
import { personTopic, type RealtimeEvent } from "@agenteschat/adapters";
import { browser, createTestServer, joinByInvitation, ORIGIN, seedOrg, signUp, type TestServer } from "./harness";

/**
 * A sign-in through the computer (ADR 0299): the routes that finish it (the callback the desktop app hands it to, and
 * `oauth/complete` with an address pasted), `relay-ready` and `relay-open`, each for the sign-in's own person only.
 */

let t: TestServer;
afterEach(() => t.close());

const SERVER = "https://mcp.example.com/mcp";
const ISSUER = "https://auth.example.com";
const RELAY = "http://127.0.0.1:47823/api/app/connectors/oauth/callback";

/** An MCP server whose authorization server says it always sends `iss`; `traded` counts the codes it was sent. */
function vendor() {
  const seen = { traded: [] as (string | null)[] };
  const http = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === SERVER && init?.method === "POST") {
      return new Response("", {
        status: 401,
        headers: {
          "www-authenticate":
            'Bearer resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource/mcp"',
        },
      });
    }
    if (url === "https://mcp.example.com/.well-known/oauth-protected-resource/mcp") {
      return Response.json({ resource: SERVER, authorization_servers: [ISSUER] });
    }
    if (url === `${ISSUER}/.well-known/oauth-authorization-server`) {
      return Response.json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/authorize`,
        token_endpoint: `${ISSUER}/token`,
        registration_endpoint: `${ISSUER}/register`,
        code_challenge_methods_supported: ["S256"],
        authorization_response_iss_parameter_supported: true,
      });
    }
    if (url === `${ISSUER}/register`) return Response.json({ client_id: "fake-client" }, { status: 201 });
    if (url === `${ISSUER}/token`) {
      seen.traded.push(new URLSearchParams(String(init?.body)).get("redirect_uri"));
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch;
  return { http, seen };
}

async function world() {
  const v = vendor();
  t = await createTestServer({ http: v.http, resolveHost: async () => ["93.184.216.34"] });
  const owner = browser(t);
  await signUp(owner, "owner@example.com");
  const { orgId } = await seedOrg(owner);
  const me = (await (await owner("/api/app/me")).json()) as { user: { id: string } };
  const heard: RealtimeEvent[] = [];
  t.adapters.pubsub.subscribe(personTopic(me.user.id), (event) => heard.push(event));
  const start = async (as = owner) => {
    const res = await as(`/api/app/organizations/${orgId}/connectors/custom`, {
      json: { serverUrl: SERVER, returnTo: `/org/${orgId}/connectors`, viaComputer: true },
    });
    const started = (await res.json()) as { status: string; authorizeUrl: string; via?: string; pendingId?: string };
    expect(started).toMatchObject({ status: "oauth", via: "computer" });
    const url = new URL(started.authorizeUrl);
    expect(url.searchParams.get("redirect_uri")).toBe(RELAY);
    return {
      state: url.searchParams.get("state") ?? "",
      pendingId: started.pendingId ?? "",
      url: started.authorizeUrl,
    };
  };
  return { v, owner, orgId, heard, start };
}

test("the desktop app hands the return to the callback: `iss` still checked, its tab told how it went, the dialog too", async () => {
  const w = await world();
  const back = async (query: string) =>
    (await w.owner(`/api/app/connectors/oauth/callback?${query}`)).headers.get("location") ?? "";
  const first = await w.start();
  expect(w.heard.at(-1)).toMatchObject({ type: "connector.relay.arm", pendingId: first.pendingId });
  // Another issuer's code (RFC 9207): stopped before it is traded, on the small page of its own tab.
  expect(await back(`state=${first.state}&code=abc&iss=${encodeURIComponent("https://other.example.com")}`)).toBe(
    `${ORIGIN}/conectado?connector_error=connector.wrong_issuer`,
  );
  expect(w.heard.at(-1)).toEqual({
    type: "connector.relay.done",
    pendingId: first.pendingId,
    error: "connector.wrong_issuer",
  });
  // Its own issuer: traded with the desktop app's address, as asked.
  const second = await w.start();
  await back(`state=${second.state}&code=abc&iss=${encodeURIComponent(ISSUER)}`);
  expect(w.v.seen.traded).toEqual([RELAY]);
  expect(w.heard.at(-1)).toMatchObject({ type: "connector.relay.done", pendingId: second.pendingId, error: "failed" });
});

test("a pasted address finishes its own person's sign-in only, `iss` checked; a sign-in not through the computer isn't taken", async () => {
  const w = await world();
  const complete = (as: typeof w.owner, json: Record<string, string>) =>
    as(`/api/app/organizations/${w.orgId}/connectors/oauth/complete`, { json });
  const mine = await w.start();
  // Someone else in the workspace pasting it: as if it never existed.
  const other = await joinByInvitation(t, w.owner, w.orgId, "member@example.com", { role: "admin" });
  expect((await complete(other, { state: mine.state, code: "abc", iss: ISSUER })).status).toBe(404);
  // Another issuer, or none from a server that always sends it: refused before anything is traded.
  const wrong = await complete(w.owner, { state: mine.state, code: "abc", iss: "https://other.example.com" });
  expect(wrong.status).toBe(400);
  expect(await wrong.json()).toMatchObject({ error: { code: "connector.wrong_issuer" } });
  expect(await (await complete(w.owner, { state: mine.state, code: "abc" })).json()).toMatchObject({
    error: { code: "connector.missing_issuer" },
  });
  expect(w.v.seen.traded).toEqual([]);
  // Its own person, its own issuer: on to the trade, with the desktop app's address.
  await complete(w.owner, { state: mine.state, code: "abc", iss: ISSUER });
  expect(w.v.seen.traded).toEqual([RELAY]);
  // A web page's ordinary sign-in comes back through the callback, never pasted.
  const plain = await w.owner(`/api/app/organizations/${w.orgId}/connectors/custom`, {
    json: { serverUrl: SERVER, returnTo: `/org/${w.orgId}/connectors` },
  });
  const { authorizeUrl } = (await plain.json()) as { authorizeUrl: string };
  const state = new URL(authorizeUrl).searchParams.get("state") ?? "";
  expect((await complete(w.owner, { state, code: "abc", iss: ISSUER })).status).toBe(404);
});

test("relay-ready and relay-open: the caller's own sign-in only, and only its own page opens", async () => {
  const w = await world();
  const mine = await w.start();
  const ready = { pendingId: mine.pendingId, device: "Example Mac", deviceId: "ab".repeat(16) };
  const other = await joinByInvitation(t, w.owner, w.orgId, "member@example.com", { role: "admin" });
  const otherReady = await other("/api/app/connectors/oauth/relay-ready", { json: ready });
  expect(otherReady.status).toBe(404);
  expect(await otherReady.json()).toMatchObject({ error: { code: "connector.relay_gone" } });
  expect((await w.owner("/api/app/connectors/oauth/relay-ready", { json: ready })).status).toBe(204);
  expect(w.heard.at(-1)).toEqual({ type: "connector.relay.ready", ...ready });

  const open = (as: typeof w.owner, authorizeUrl: string) =>
    as(`/api/app/organizations/${w.orgId}/connectors/oauth/relay-open`, {
      json: { pendingId: mine.pendingId, authorizeUrl, deviceId: ready.deviceId },
    });
  expect((await open(other, mine.url)).status).toBe(404);
  const elsewhere = await open(w.owner, mine.url.replace("auth.example.com", "evil.example.com"));
  expect(await elsewhere.json()).toMatchObject({ error: { code: "connector.relay_url" } });
  expect((await open(w.owner, mine.url)).status).toBe(204);
  expect(w.heard.at(-1)).toMatchObject({
    type: "connector.relay.open",
    deviceId: ready.deviceId,
    authorizeUrl: mine.url,
  });
});

test("handed to the desktop app's window, `iss` rides along and is checked again: a paste without it can't skip it", async () => {
  const w = await world();
  const mine = await w.start();
  const deviceId = "ab".repeat(16);
  const complete = (json: Record<string, string>) =>
    w.owner(`/api/app/organizations/${w.orgId}/connectors/oauth/complete`, { json });
  // Told again for an app opened later; its return then moves to the desktop window.
  expect(
    (
      await w.owner(`/api/app/organizations/${w.orgId}/connectors/oauth/relay-arm`, {
        json: { pendingId: mine.pendingId },
      })
    ).status,
  ).toBe(204);
  expect(w.heard.at(-1)).toMatchObject({ type: "connector.relay.arm", pendingId: mine.pendingId });
  await w.owner(`/api/app/organizations/${w.orgId}/connectors/oauth/relay-open`, {
    json: { pendingId: mine.pendingId, authorizeUrl: mine.url, deviceId },
  });
  const back = await w.owner(
    `/api/app/connectors/oauth/callback?state=${mine.state}&code=abc&iss=${encodeURIComponent(ISSUER)}`,
  );
  const link = new URL(decodeURIComponent(new URL(back.headers.get("location") ?? "").hash.slice(1)));
  expect(link.searchParams.get("iss")).toBe(ISSUER);
  // A desktop-return sign-in through the computer pasted without `iss`, from a server that always sends it: stopped.
  expect(await (await complete({ state: mine.state, code: "abc" })).json()).toMatchObject({
    error: { code: "connector.missing_issuer" },
  });
  expect(w.v.seen.traded).toEqual([]);
  await complete({ state: mine.state, code: "abc", iss: ISSUER });
  expect(w.v.seen.traded).toEqual([RELAY]);
});
