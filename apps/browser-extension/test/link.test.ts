import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { BROWSER_DEVICE_PATH } from "@agenteschat/adapters/browser-device";
import { deviceApi, exchange } from "../src/link";

const server = "https://app.example.com";
const token = `acbd_${"T".repeat(43)}`;
const code = `acbp_${"P".repeat(32)}`;

const watchFetch = () => spyOn(globalThis, "fetch");
let transport: ReturnType<typeof watchFetch>;
beforeEach(() => {
  transport = watchFetch();
});
afterEach(() => {
  transport.mockRestore();
});

test("exchange and authenticated calls omit ambient cookies, reject redirects and keep secrets out of URLs", async () => {
  const session = new AbortController();
  const api = deviceApi({ server, token }, session.signal);
  transport.mockResolvedValueOnce(Response.json({ token, browser: { id: "one" } }));
  expect((await exchange(server, code, "Browser")).token).toBe(token);
  transport.mockResolvedValueOnce(Response.json({ id: "one" }));
  await api.status();
  transport.mockResolvedValueOnce(Response.json({ offer: null }));
  await api.poll();
  transport.mockResolvedValueOnce(Response.json({ domains: null }));
  await api.begin("request");
  transport.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await api.answer("request", { ok: false, text: "Declined" });
  transport.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await api.pause(true);
  session.abort();
  transport.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await api.disconnect();
  const endpoints = [
    "POST pair",
    "GET status",
    "POST poll",
    "POST begin",
    "POST answer",
    "POST pause",
    "DELETE disconnect",
  ];
  expect(transport.mock.calls).toHaveLength(endpoints.length);
  for (const [i, [url, options]] of transport.mock.calls.entries()) {
    const [method, path] = endpoints[i]?.split(" ") ?? [];
    expect(url).toBe(`${server}${BROWSER_DEVICE_PATH}/${path}`);
    expect(options).toMatchObject({
      method,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    expect(new Headers(options?.headers).get("authorization")).toBe(i === 0 ? null : `Bearer ${token}`);
    if (path === "disconnect") expect(options?.signal?.aborted).toBe(false);
  }
});

test("a failed exchange never installs a malformed token, and only an authenticated 401 signals revocation", async () => {
  transport.mockResolvedValueOnce(Response.json({ token: "short", browser: { id: "one" } }));
  await expect(exchange(server, code, "My browser")).rejects.toThrow("invalid");
  transport.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await expect(exchange(server, code, "My browser")).rejects.toThrow("invalid");
  const api = deviceApi({ server, token }, new AbortController().signal);
  for (const [status, issue] of [
    [401, "revoked"],
    [403, "access"],
    [409, "expired"],
    [429, "slow"],
    [503, "offline"],
  ] as const) {
    transport.mockResolvedValueOnce(new Response(null, { status }));
    await expect(api.status()).rejects.toThrow(issue);
  }
});
