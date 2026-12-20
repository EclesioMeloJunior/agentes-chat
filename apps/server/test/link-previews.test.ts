import { afterEach, expect, test } from "bun:test";
import { browser, createTestServer, seedOrg, signUp, type TestServer } from "./harness";

let t: TestServer;
afterEach(() => t?.close());

const PAGE = "https://news.example.com/story";

/** A fake web with one page; every address asked is recorded. */
function fakeWeb() {
  const asked: string[] = [];
  const http = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    asked.push(url);
    if (url !== PAGE) return new Response("not here", { status: 404 });
    return new Response(
      `<html><head><meta property="og:title" content="Rockets &amp; ships">
        <meta property="og:site_name" content="Example News">
        <meta property="og:image" content="/cover.jpg"></head><body></body></html>`,
      { headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }) as typeof fetch;
  return { http, asked };
}

test("GET /link-preview: a member gets what a page says about itself, read once by the server; nobody else does", async () => {
  const web = fakeWeb();
  t = await createTestServer({
    env: { ALLOW_SIGNUP: "true" },
    http: web.http,
    resolveHost: async (host) => (host === "intranet.example.com" ? ["10.1.2.3"] : ["93.184.216.34"]),
  });
  const owner = browser(t);
  await signUp(owner, "owner@example.com");
  const { orgId, channelId } = await seedOrg(owner);
  const links = [PAGE, "http://news.example.com/story", "https://intranet.example.com/", "https://gone.example.com/"];
  const sent = await owner(`/api/app/organizations/${orgId}/channels/${channelId}/messages`, {
    method: "POST",
    json: { body: links.join(" ") },
  });
  const { id: messageId } = (await sent.json()) as { id: string };
  const preview = (b: typeof owner, query: Record<string, string>) =>
    b(`/api/app/organizations/${orgId}/link-preview?${new URLSearchParams(query)}`);
  const ask = (b: typeof owner, url: string) => preview(b, { url, messageId });

  // With no message (an app from before this), or an address that isn't in it, no page is read.
  expect(await (await preview(owner, { url: PAGE })).json()).toEqual({ preview: null });
  expect(await (await ask(owner, "https://news.example.com/elsewhere")).json()).toEqual({ preview: null });
  expect(web.asked.filter((u) => new URL(u).host === "news.example.com")).toEqual([]);

  const res = await ask(owner, PAGE);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("private, max-age=3600");
  expect(await res.json()).toEqual({
    preview: {
      url: PAGE,
      title: "Rockets & ships",
      description: null,
      siteName: "Example News",
      image: "https://news.example.com/cover.jpg",
      icon: null,
    },
  });
  // Kept: asked again, the page isn't.
  await ask(owner, PAGE);
  expect(web.asked.filter((u) => u === PAGE)).toHaveLength(1);

  // Nothing to show: not https, a private network, a page that isn't there. Never an error.
  for (const url of links.slice(1)) {
    const none = await ask(owner, url);
    expect(none.status).toBe(200);
    expect(await none.json()).toEqual({ preview: null });
  }
  expect(web.asked).not.toContain("https://intranet.example.com/");
  // No address at all is a bad request.
  expect((await owner(`/api/app/organizations/${orgId}/link-preview`)).status).toBe(400);

  // Signed out, or someone of another workspace: nothing, and the page isn't asked for them.
  expect((await ask(browser(t), PAGE)).status).toBe(401);
  const outsider = browser(t);
  await signUp(outsider, "outsider@example.com");
  expect((await ask(outsider, "https://news.example.com/other")).status).toBe(403);
  expect(web.asked).not.toContain("https://news.example.com/other");
});
