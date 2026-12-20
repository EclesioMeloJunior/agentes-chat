import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { eq, schema } from "@agenteschat/db";
import {
  ASC_TOKEN_SECONDS,
  ascToken,
  createVaultItem,
  newPluginCredential,
  setAgentHold,
  setOrgStanding,
  signPluginToken,
  type VaultDeps,
} from "../src";
import { type Fixture, setup } from "./fixtures";

/** A PEM block's label, joined at run time: two blocks in one file read as one key to the secret scan. */
const KEY_LABEL = ["PRIVATE", "KEY"].join(" ");

/**
 * The short-lived tokens a plugin's program asks the server for (ADR 0280 §4): App Store Connect's key stays in the
 * Vault, the computer holds only the install's own credential (`agp_<install>_<secret>`, its SHA-256 on the row), and
 * each answer is an ES256 token for 19 minutes, refused while the agent is held or archived or the workspace paused.
 */

let f: Fixture;
afterEach(async () => {
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

const ISSUER = "69a6de70-03db-47e3-e053-5b8c7c11a4d1";
const KEY_ID = "2X9R4HXF34";
const NOW = new Date("2026-12-08T12:00:00.000Z");

const sha256Hex = (text: string) => createHash("sha256").update(text).digest("hex");
const b64uJson = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

/** A P-256 key pair, its private half as App Store Connect's `.p8` (PKCS #8 PEM). */
async function p8Pair() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const der = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64");
  const pem = `-----BEGIN ${KEY_LABEL}-----\n${der.match(/.{1,64}/g)?.join("\n")}\n-----END ${KEY_LABEL}-----\n`;
  return { pem, publicKey: pair.publicKey };
}

/** Whether a JWT's signature is ES256's over its first two parts, by `publicKey`. */
async function verifies(token: string, publicKey: CryptoKey) {
  const [header = "", payload = "", signature = ""] = token.split(".");
  const raw = Buffer.from(signature, "base64url");
  expect(raw.byteLength).toBe(64);
  return crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    raw,
    new TextEncoder().encode(`${header}.${payload}`),
  );
}

/**
 * An App Store Connect install of `@dev`'s, as its configure step leaves it: its three Vault keys (shared with no
 * agent) and the hash of its credential.
 */
async function ascInstall(options: { pem?: string; plugin?: string } = {}) {
  f = await setup();
  const vault: VaultDeps = {
    db: f.db,
    keyWrapper: f.keyWrapper,
    keyWrappers: [f.keyWrapper],
    sources: {},
    pubsub: f.pubsub,
  };
  const pair = await p8Pair();
  const keys = { issuerId: "ASC_ISSUER_ID_DEV", keyId: "ASC_KEY_ID_DEV", privateKey: "ASC_PRIVATE_KEY_DEV" };
  const values = { issuerId: ISSUER, keyId: KEY_ID, privateKey: options.pem ?? pair.pem };
  const vaultItemIds: string[] = [];
  for (const field of ["issuerId", "keyId", "privateKey"] as const) {
    const item = await createVaultItem(vault, f.owner.id, f.org.id, {
      kind: "key",
      scope: "team",
      title: "",
      keyName: keys[field],
      secret: values[field],
      access: { everyone: false, roleIds: [], userIds: [], allAgents: false, agentIds: [] },
    });
    vaultItemIds.push(item.id);
  }
  const id = Bun.randomUUIDv7();
  const credential = newPluginCredential(id);
  await f.db.insert(schema.agentPlugins).values({
    id,
    orgId: f.org.id,
    agentId: f.agent.id,
    plugin: options.plugin ?? "app-store-connect",
    status: "ready",
    detail: { keys },
    vaultItemIds,
    tokenHash: credential.hash,
  });
  const deps = { db: f.db, vault, now: () => NOW };
  const sign = (value = credential.value) => signPluginToken(deps, value);
  return { id, credential, deps, sign, vault, vaultItemIds, publicKey: pair.publicKey };
}

describe("the install's credential", () => {
  test("agp_<install id>_<secret>: only the secret's SHA-256 is kept, and each one is new", () => {
    const id = Bun.randomUUIDv7();
    const one = newPluginCredential(id);
    const two = newPluginCredential(id);
    expect(one.value).toMatch(new RegExp(`^agp_${id}_[A-Za-z0-9_-]{43}$`));
    const secret = one.value.slice(`agp_${id}_`.length);
    expect(one.hash).toBe(sha256Hex(secret));
    expect(one.hash).toMatch(/^[0-9a-f]{64}$/);
    // The hash names nothing of the value.
    expect(one.value).not.toContain(one.hash);
    expect(two.value).not.toBe(one.value);
    expect(two.hash).not.toBe(one.hash);
  });

  test("its hash is what the row keeps", async () => {
    const a = await ascInstall();
    const [row] = await f.db.select().from(schema.agentPlugins).where(eq(schema.agentPlugins.id, a.id));
    expect(row?.tokenHash).toBe(a.credential.hash);
    expect(JSON.stringify(row)).not.toContain(a.credential.value.slice(`agp_${a.id}_`.length));
  });

  test("a wrong credential is refused, as is one in the wrong shape or for another install", async () => {
    const a = await ascInstall();
    expect((await a.sign()).ok).toBe(true);
    // Read with the line end the computer's file may give it.
    expect((await a.sign(`${a.credential.value}\n`)).ok).toBe(true);
    const secret = a.credential.value.slice(`agp_${a.id}_`.length);
    const other = newPluginCredential(a.id).value;
    const someoneElses = `agp_${Bun.randomUUIDv7()}_${secret}`;
    const refused = { ok: false, status: 401, reason: "This plugin's credential isn't valid." } as const;
    for (const wrong of [
      other,
      someoneElses,
      "",
      "agp_",
      a.credential.value.slice(0, -1),
      `${a.credential.value}x`,
      a.credential.value.replace("agp_", "agx_"),
      a.credential.hash,
      `Bearer ${a.credential.value}`,
    ]) {
      expect([wrong, await a.sign(wrong)]).toEqual([wrong, refused]);
    }
  });

  test("an install with no credential, or of a plugin whose server signs nothing, gets none", async () => {
    const a = await ascInstall({ plugin: "x-api" });
    expect(await a.sign()).toMatchObject({ ok: false, status: 401 });
    await f.db.update(schema.agentPlugins).set({ plugin: "app-store-connect", tokenHash: null });
    expect(await a.sign()).toMatchObject({ ok: false, status: 401 });
  });

  test("once the install is gone its credential is refused", async () => {
    const a = await ascInstall();
    expect((await a.sign()).ok).toBe(true);
    await f.db.delete(schema.agentPlugins).where(eq(schema.agentPlugins.id, a.id));
    expect(await a.sign()).toMatchObject({ ok: false, status: 401 });
  });
});

describe("the token", () => {
  test("an ES256 JWT for App Store Connect that lasts 19 minutes, signed with the team's key", async () => {
    const a = await ascInstall();
    const answer = await a.sign();
    if (!answer.ok) throw new Error(answer.reason);
    const [header = "", payload = ""] = answer.token.split(".");
    expect(answer.token.split(".")).toHaveLength(3);
    expect(b64uJson(header)).toEqual({ alg: "ES256", kid: KEY_ID, typ: "JWT" });
    const iat = Math.floor(NOW.getTime() / 1000);
    expect(b64uJson(payload)).toEqual({ iss: ISSUER, iat, exp: iat + 19 * 60, aud: "appstoreconnect-v1" });
    // Under Apple's limit of 20 minutes.
    expect(ASC_TOKEN_SECONDS).toBe(19 * 60);
    expect(await verifies(answer.token, a.publicKey)).toBe(true);
    // Another key's signature doesn't pass.
    expect(await verifies(answer.token, (await p8Pair()).publicKey)).toBe(false);
  });

  test("ascToken by itself: the time it is given, and a key that isn't a P-256 key can't sign", async () => {
    const pair = await p8Pair();
    const at = Date.UTC(2026, 0, 1, 9, 30, 15, 700);
    const token = await ascToken({ issuerId: ISSUER, keyId: KEY_ID, privateKey: pair.pem }, at);
    const payload = b64uJson(token.split(".")[1] ?? "");
    expect(payload.iat).toBe(Math.floor(at / 1000));
    expect(payload.exp - payload.iat).toBe(ASC_TOKEN_SECONDS);
    expect(await verifies(token, pair.publicKey)).toBe(true);
    await expect(ascToken({ issuerId: ISSUER, keyId: KEY_ID, privateKey: "not a key" })).rejects.toThrow();
  });

  test("a key in the Vault that can't sign, or keys gone from it, or no Vault: a 409 that says which", async () => {
    const broken = await ascInstall({ pem: `-----BEGIN ${KEY_LABEL}-----\nAAAA\n-----END ${KEY_LABEL}-----` });
    expect(await broken.sign()).toEqual({
      ok: false,
      status: 409,
      reason: "The App Store Connect key in the Vault can't sign.",
    });
    await f.close();

    const a = await ascInstall();
    expect(await signPluginToken({ db: f.db }, a.credential.value)).toMatchObject({ ok: false, status: 409 });
    await f.db.delete(schema.vaultItems).where(eq(schema.vaultItems.id, a.vaultItemIds[2] as string));
    expect(await a.sign()).toEqual({
      ok: false,
      status: 409,
      reason: "The App Store Connect key is gone from the Vault.",
    });
  });
});

describe("who gets none", () => {
  test("a held agent, then one let go", async () => {
    const a = await ascInstall();
    await setAgentHold(f.db, f.org.id, f.agent.id, { held: true, reason: "Review" });
    expect(await a.sign()).toMatchObject({ ok: false, status: 403 });
    await setAgentHold(f.db, f.org.id, f.agent.id, { held: false, reason: null });
    expect((await a.sign()).ok).toBe(true);
  });

  test("an archived agent, or one deleted", async () => {
    const a = await ascInstall();
    await f.db.update(schema.agents).set({ archivedAt: new Date() }).where(eq(schema.agents.id, f.agent.id));
    expect(await a.sign()).toEqual({ ok: false, status: 403, reason: "This plugin's agent is archived." });
    await f.db
      .update(schema.agents)
      .set({ archivedAt: null, deletedAt: new Date() })
      .where(eq(schema.agents.id, f.agent.id));
    expect(await a.sign()).toMatchObject({ ok: false, status: 403 });
  });

  test("a workspace on hold or suspended, then active again", async () => {
    const a = await ascInstall();
    const standing = (state: "active" | "hold" | "suspended") =>
      setOrgStanding({ db: f.db, pubsub: f.pubsub }, f.org.id, {
        state,
        reason: state === "active" ? null : "Unpaid invoice",
        notice: "shown",
      });
    await standing("hold");
    expect(await a.sign()).toMatchObject({ ok: false, status: 403 });
    await standing("suspended");
    expect(await a.sign()).toMatchObject({ ok: false, status: 403 });
    await standing("active");
    expect((await a.sign()).ok).toBe(true);
  });

  test("an install that stopped or waits for a person", async () => {
    const a = await ascInstall();
    for (const status of ["failed", "waiting"]) {
      await f.db.update(schema.agentPlugins).set({ status }).where(eq(schema.agentPlugins.id, a.id));
      expect([status, await a.sign()]).toEqual([
        status,
        { ok: false, status: 403, reason: "This plugin stopped. Connect it again from Settings › Apps." },
      ]);
    }
    // Mid-way (its own configure and check ask) and broken (the sweep's check asks) still get one.
    for (const status of ["installing", "broken"]) {
      await f.db.update(schema.agentPlugins).set({ status }).where(eq(schema.agentPlugins.id, a.id));
      expect([status, (await a.sign()).ok]).toEqual([status, true]);
    }
  });
});
