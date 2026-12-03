import { afterEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { acceptsGzip, COMPRESS_MIN_BYTES, compressJson } from "../src/http/compress";
import { browser, createTestServer, seedOrg, type TestServer } from "./harness";

let t: TestServer | undefined;
afterEach(async () => {
  await t?.close();
  t = undefined;
});

const gunzipJson = async (res: Response) =>
  JSON.parse(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await res.arrayBuffer()))));

/** A small app with the middleware alone, for the answers the real routes don't give. */
function bench() {
  const app = new Hono();
  app.use("*", compressJson);
  const big = { items: Array.from({ length: 400 }, (_, i) => ({ id: i, name: `item ${i}`, note: "x".repeat(20) })) };
  app.get("/big", (c) => c.json(big));
  app.get("/huge", (c) => c.json({ pad: "agentes ".repeat(60_000) }));
  app.get("/small", (c) => c.json({ ok: true }));
  app.get("/text", (c) => c.text("y".repeat(10_000)));
  app.get("/events", (c) =>
    c.body("data: x\n\n".repeat(500), 200, { "content-type": "text/event-stream", "cache-control": "no-cache" }),
  );
  app.get("/no-transform", (c) => c.json(big, 200, { "cache-control": "no-store, no-transform" }));
  app.get("/encoded", (c) =>
    c.body(Bun.gzipSync(JSON.stringify(big)), 200, {
      "content-type": "application/json",
      "content-encoding": "gzip",
    }),
  );
  return { app, big };
}

describe("the app's JSON answers go gzipped to a client that takes it", () => {
  test("a large list is gzipped, with its length and Vary; the same bytes once opened", async () => {
    const { app, big } = bench();
    const res = await app.request("/big", { headers: { "accept-encoding": "gzip, deflate, br" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-encoding")).toBe("gzip");
    expect(res.headers.get("vary")).toBe("Accept-Encoding");
    expect(res.headers.get("content-type")).toContain("application/json");
    const raw = await res.clone().bytes();
    expect(Number(res.headers.get("content-length"))).toBe(raw.byteLength);
    expect(raw.byteLength).toBeLessThan(JSON.stringify(big).length / 3);
    expect(await gunzipJson(res)).toEqual(big);
  });

  test("a very large one is gzipped on a stream", async () => {
    const { app } = bench();
    const res = await app.request("/huge", { headers: { "accept-encoding": "gzip" } });
    expect(res.headers.get("content-encoding")).toBe("gzip");
    expect(res.headers.get("content-length")).toBeNull();
    const body = (await gunzipJson(res)) as { pad: string };
    expect(body.pad.length).toBe("agentes ".length * 60_000);
  });

  test("a client that doesn't say gzip, or refuses it, gets it plain", async () => {
    const { app, big } = bench();
    for (const header of [undefined, "identity", "gzip;q=0", "br"]) {
      const res = await app.request("/big", header ? { headers: { "accept-encoding": header } } : {});
      expect(res.headers.get("content-encoding")).toBeNull();
      expect(res.headers.get("vary")).toBe("Accept-Encoding");
      expect(await res.json()).toEqual(big);
    }
  });

  test("small answers, other types, streams, no-transform and encoded answers pass as they are", async () => {
    const { app, big } = bench();
    const ask = (path: string) => app.request(path, { headers: { "accept-encoding": "gzip" } });
    const small = await ask("/small");
    expect(small.headers.get("content-encoding")).toBeNull();
    expect(await small.json()).toEqual({ ok: true });
    expect(JSON.stringify({ ok: true }).length).toBeLessThan(COMPRESS_MIN_BYTES);
    expect((await ask("/text")).headers.get("content-encoding")).toBeNull();
    const events = await ask("/events");
    expect(events.headers.get("content-encoding")).toBeNull();
    expect(await events.text()).toStartWith("data: x");
    expect((await ask("/no-transform")).headers.get("content-encoding")).toBeNull();
    const encoded = await ask("/encoded");
    expect(encoded.headers.get("content-encoding")).toBe("gzip");
    expect(await gunzipJson(encoded)).toEqual(big);
  });

  test("Accept-Encoding is read with its weights", () => {
    expect(acceptsGzip("gzip")).toBe(true);
    expect(acceptsGzip("gzip, deflate, br")).toBe(true);
    expect(acceptsGzip("br;q=1.0, gzip;q=0.8, *;q=0.1")).toBe(true);
    expect(acceptsGzip("*")).toBe(true);
    expect(acceptsGzip("gzip;q=0")).toBe(false);
    expect(acceptsGzip("br, *;q=0")).toBe(false);
    expect(acceptsGzip("identity")).toBe(false);
    expect(acceptsGzip(undefined)).toBe(false);
  });

  test("on the server: the app's API gzips, with a session and its cookie intact", async () => {
    t = await createTestServer();
    const b = browser(t);
    const res0 = await b("/api/auth/sign-up/email", {
      json: { email: "ana@example.com", password: "correct horse battery", name: "Ana" },
    });
    expect(res0.status).toBe(200);
    const { orgId } = await seedOrg(b);
    const plain = await b(`/api/app/organizations/${orgId}/agents`);
    const zipped = await b(`/api/app/organizations/${orgId}/agents`, { headers: { "accept-encoding": "gzip" } });
    expect(zipped.status).toBe(200);
    expect(zipped.headers.get("content-encoding")).toBe("gzip");
    // The headers every API answer carries are still there.
    expect(zipped.headers.get("cache-control")).toBe("no-store");
    expect(zipped.headers.get("x-request-id")).toBeTruthy();
    expect(await gunzipJson(zipped)).toEqual(await plain.json());
    // Errors are JSON too, and small: plain.
    const missing = await b(`/api/app/organizations/${orgId}/agents/00000000-0000-4000-8000-000000000000`, {
      headers: { "accept-encoding": "gzip" },
    });
    expect(missing.headers.get("content-encoding")).toBeNull();
  });
});
