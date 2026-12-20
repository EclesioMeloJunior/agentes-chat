import { afterEach, expect, test } from "bun:test";
import { schema } from "@agenteschat/db";
import {
  type AuthServerMetadata,
  beginMcpOAuth,
  type CustomDeps,
  connectorClientUrl,
  ensureOAuthClient,
  expectedIssuer,
  issuerRefusal,
  mcpPreset,
  oauthRedirectUri,
  peekOAuthState,
  ValidationError,
} from "../src";
import { type Fixture, setup } from "./fixtures";

let f: Fixture;
afterEach(() => f?.close());

const SERVER = "https://mcp.example.com/mcp";
const ISSUER = "https://auth.example.com";
const PUBLIC = "https://chat.example.com";
const DOCUMENT = "https://chat.example.com/oauth/connector-client";
const CALLBACK = "https://chat.example.com/api/app/connectors/oauth/callback";

/** Every example.com host is public but `private.example.com`, which a self-host on a private network would be. */
const dns = async (host: string) => (host === "private.example.com" ? ["10.0.0.9"] : ["93.184.216.34"]);

/** A fake authorization server: CIMD and `iss` as asked, and DCR answering `register` (none: no registration). */
function authServer(options: { cimd?: boolean; iss?: boolean; register?: () => Response } = {}) {
  const seen = { fetched: [] as string[], registrations: 0 };
  const meta: AuthServerMetadata = {
    issuer: ISSUER,
    authorization_endpoint: `${ISSUER}/authorize`,
    token_endpoint: `${ISSUER}/token`,
    code_challenge_methods_supported: ["S256"],
    ...(options.register ? { registration_endpoint: `${ISSUER}/register` } : {}),
    ...(options.cimd ? { client_id_metadata_document_supported: true } : {}),
    ...(options.iss ? { authorization_response_iss_parameter_supported: true } : {}),
  };
  const http = (async (input: string | URL) => {
    const url = String(input);
    seen.fetched.push(url);
    if (url === `${ISSUER}/.well-known/oauth-authorization-server`) return Response.json(meta);
    if (url === `${ISSUER}/register` && options.register) {
      seen.registrations++;
      return options.register();
    }
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch;
  return { meta, http, seen };
}

const warned: { message: string; data?: Record<string, unknown> }[] = [];
const depsOf = (http: typeof fetch, publicUrl = PUBLIC): CustomDeps => ({
  db: f.db,
  keyWrappers: [f.keyWrapper],
  publicUrl,
  resolveHost: dns,
  http,
  log: { warn: (message, data) => warned.push({ message, ...(data ? { data } : {}) }) },
});

const begin = (deps: CustomDeps, serverUrl = SERVER, issuer = ISSUER) =>
  beginMcpOAuth(deps, f.owner.id, f.org.id, {
    connector: "custom",
    serverUrl,
    resource: serverUrl,
    issuer,
    scopes: [],
  });

const registered = () => Response.json({ client_id: "fake-dcr-client" }, { status: 201 });

test("the expected issuer is the one the metadata was fetched for, or the metadata's own at that origin, never elsewhere", () => {
  expect(expectedIssuer(ISSUER, { issuer: ISSUER })).toBe(ISSUER);
  expect(expectedIssuer(ISSUER, { issuer: `${ISSUER}/` })).toBe(`${ISSUER}/`);
  expect(expectedIssuer(`${ISSUER}/tenant`, { issuer: ISSUER })).toBe(ISSUER);
  expect(expectedIssuer(ISSUER, { issuer: "https://other.example.com" })).toBe(ISSUER);
  expect(expectedIssuer(ISSUER, { issuer: "" })).toBe(ISSUER);
  expect(expectedIssuer(ISSUER, {} as { issuer: string })).toBe(ISSUER);
});

test("no registration endpoint, CIMD offered, a public https PUBLIC_URL: our document's URL is the client", async () => {
  f = await setup();
  const as = authServer({ cimd: true });
  const started = await begin(depsOf(as.http));
  if (started.status !== "oauth") throw new Error(`expected oauth, got ${started.status}`);
  const url = new URL(started.authorizeUrl);
  expect(url.searchParams.get("client_id")).toBe(DOCUMENT);
  expect(url.searchParams.get("redirect_uri")).toBe(CALLBACK);
  expect(await f.db.select().from(schema.oauthClients)).toMatchObject([
    { issuer: ISSUER, clientId: DOCUMENT, tokenAuthMethod: "none", redirectUris: [CALLBACK], secretCiphertext: null },
  ]);
  // The document's URL however PUBLIC_URL is written: one string.
  expect(connectorClientUrl("https://Chat.Example.com:443/")).toBe(DOCUMENT);
  expect(oauthRedirectUri(PUBLIC)).toBe(CALLBACK);
});

test("ElevenLabs' server (no registration, CIMD offered, `iss` sent) signs in with our document and every scope it lists", async () => {
  f = await setup();
  const as = authServer({ cimd: true, iss: true });
  const serverUrl = "https://api.elevenlabs.io/v1/mcp";
  const scopes = ["convai_read", "convai_write", "text_to_speech"];
  const started = await beginMcpOAuth(depsOf(as.http), f.owner.id, f.org.id, {
    connector: "custom",
    serverUrl,
    resource: serverUrl,
    issuer: ISSUER,
    scopes,
  });
  if (started.status !== "oauth") throw new Error(`expected oauth, got ${started.status}`);
  const url = new URL(started.authorizeUrl);
  expect(url.searchParams.get("client_id")).toBe(DOCUMENT);
  expect(url.searchParams.get("scope")).toBe(scopes.join(" "));
  expect(url.searchParams.get("resource")).toBe(serverUrl);
  expect(as.seen.registrations).toBe(0);
});

test("CIMD needs an https PUBLIC_URL the vendor can fetch: plain http or a private address stays not approved, saying why", async () => {
  f = await setup();
  warned.length = 0;
  for (const publicUrl of ["http://chat.example.com", "https://private.example.com"]) {
    const as = authServer({ cimd: true });
    expect(await begin(depsOf(as.http, publicUrl))).toEqual({
      status: "needs_key",
      reason: "not_approved",
      cimdUnreachable: true,
    });
  }
  expect(warned.map((w) => w.data?.url)).toEqual([
    "http://chat.example.com/oauth/connector-client",
    "https://private.example.com/oauth/connector-client",
  ]);
  // A refused registration keeps its own words beside it.
  const refused = authServer({
    cimd: true,
    register: () => Response.json({ error: "invalid_client_metadata", error_description: "nope" }, { status: 400 }),
  });
  expect(await begin(depsOf(refused.http, "http://chat.example.com"))).toEqual({
    status: "needs_key",
    reason: "not_approved",
    detail: "invalid_client_metadata: nope",
    cimdUnreachable: true,
  });
  // A server that doesn't take CIMD: as before.
  expect(await begin(depsOf(authServer().http))).toEqual({ status: "needs_key", reason: "not_approved" });
  expect(await f.db.select().from(schema.oauthClients)).toHaveLength(0);
});

test("a refused registration falls back to CIMD; a working one stays first unless the vendor's preset prefers CIMD", async () => {
  f = await setup();
  const input = { redirectUris: [CALLBACK], scope: null };
  const refused = authServer({ cimd: true, register: () => Response.json({ error: "nope" }, { status: 403 }) });
  const deps = depsOf(refused.http);
  expect(await ensureOAuthClient(deps, f.org.id, ISSUER, refused.meta, input)).toMatchObject({ clientId: DOCUMENT });
  expect(refused.seen.registrations).toBe(1);

  const works = authServer({ cimd: true, register: registered });
  const dcr = await ensureOAuthClient({ ...deps, http: works.http }, f.org.id, ISSUER, works.meta, input);
  expect(dcr).toMatchObject({ clientId: "fake-dcr-client" });
  expect(works.seen.registrations).toBe(1);

  const preferred = authServer({ cimd: true, register: registered });
  const cimd = await ensureOAuthClient({ ...deps, http: preferred.http }, f.org.id, ISSUER, preferred.meta, {
    ...input,
    preferCimd: true,
  });
  expect(cimd).toMatchObject({ clientId: DOCUMENT, tokenAuthMethod: "none" });
  expect(preferred.seen.registrations).toBe(0);
  // One row per (org, issuer), replaced in place while nothing uses it.
  expect(await f.db.select().from(schema.oauthClients)).toHaveLength(1);
});

test("a client an active connection uses is never replaced, not even for a vendor that prefers CIMD", async () => {
  f = await setup();
  const works = authServer({ cimd: true, register: registered });
  const deps = depsOf(works.http);
  const input = { redirectUris: [CALLBACK], scope: null };
  const client = await ensureOAuthClient(deps, f.org.id, ISSUER, works.meta, input);
  if (!client || "notApproved" in client) throw new Error("expected a client");
  await f.db.insert(schema.connectorConnections).values({
    orgId: f.org.id,
    connector: "custom",
    label: "Example",
    serverUrl: SERVER,
    authType: "oauth",
    toolPrefix: "example",
    oauthClientId: client.id,
  });
  const again = await ensureOAuthClient(deps, f.org.id, ISSUER, works.meta, { ...input, preferCimd: true });
  expect(again).toMatchObject({ id: client.id, clientId: "fake-dcr-client" });
  expect(works.seen.registrations).toBe(1);
});

test("RFC 9207: every MCP sign-in keeps its issuer; another `iss` is refused, a missing one only where promised", async () => {
  f = await setup();
  const stateOf = async (iss: boolean) => {
    const started = await begin(depsOf(authServer({ cimd: true, iss }).http));
    if (started.status !== "oauth") throw new Error(`expected oauth, got ${started.status}`);
    return peekOAuthState({ db: f.db }, new URL(started.authorizeUrl).searchParams.get("state") ?? "");
  };
  const promised = await stateOf(true);
  expect(promised).toMatchObject({ issuer: ISSUER, issuerRequired: true });
  expect(issuerRefusal(promised, ISSUER)).toBeNull();
  expect(issuerRefusal(promised, "https://other.example.com")).toBe("connector.wrong_issuer");
  expect(issuerRefusal(promised, undefined)).toBe("connector.missing_issuer");

  // One that doesn't say it sends `iss` (an attacker's, in a mix-up): another issuer is still refused.
  const quiet = await stateOf(false);
  expect(quiet).toMatchObject({ issuer: ISSUER, issuerRequired: false });
  expect(issuerRefusal(quiet, undefined)).toBeNull();
  expect(issuerRefusal(quiet, ISSUER)).toBeNull();
  expect(issuerRefusal(quiet, "https://other.example.com")).toBe("connector.wrong_issuer");
  // A sign-in that isn't an MCP one has nothing to check.
  expect(issuerRefusal({ issuer: null, issuerRequired: false }, "https://other.example.com")).toBeNull();
});

test("a vendor that lists the AI apps it lets in is refused in our words before anything is asked of it, by server or issuer host", async () => {
  f = await setup();
  for (const [serverUrl, issuer] of [
    ["https://mcp.heygen.com/mcp/v1/", ISSUER],
    [SERVER, "https://mcp.heygen.com"],
  ] as const) {
    const as = authServer({ cimd: true, register: registered });
    const refused = await begin(depsOf(as.http), serverUrl, issuer).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ValidationError);
    expect(refused).toMatchObject({ code: "connector.closed_to_gateways", params: { name: "HeyGen" } });
    expect(as.seen.fetched).toEqual([]);
  }
  expect(await f.db.select().from(schema.oauthStates)).toHaveLength(0);
});

test("a preset's own scopes replace the ones its server lists: Ramp signs in asking only to read", async () => {
  f = await setup();
  const as = authServer({ register: registered });
  const serverUrl = "https://mcp.ramp.com/mcp";
  const started = await beginMcpOAuth(depsOf(as.http), f.owner.id, f.org.id, {
    connector: "custom",
    serverUrl,
    resource: serverUrl,
    issuer: ISSUER,
    scopes: ["cards:write", "funds:write", "transactions:read"],
  });
  if (started.status !== "oauth") throw new Error(`expected oauth, got ${started.status}`);
  const asked = new URL(started.authorizeUrl).searchParams.get("scope")?.split(" ");
  expect(asked).toEqual([...(mcpPreset("ramp")?.scopes ?? [])]);
  expect(asked).not.toContain("cards:write");
});
