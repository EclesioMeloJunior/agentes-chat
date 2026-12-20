import { describe, expect, test } from "bun:test";
import { wikiMapEvent, wikiMapScript, wikiMapStays, wikiMapUrl } from "../../src/features/wiki/wiki-map-page";

const server = "https://app.example.com";
const from = (data: unknown, url = `${server}/wiki-map.html`) => ({ url, data: JSON.stringify(data) });

describe("the wiki map's page on the phone", () => {
  test("only the server's own page loads in it", () => {
    expect(wikiMapUrl(server)).toBe(`${server}/wiki-map.html`);
    expect(wikiMapStays(server, `${server}/wiki-map.html`)).toBe(true);
    expect(wikiMapStays(server, `${server}/login`)).toBe(false);
    expect(wikiMapStays(server, "https://evil.example.org/wiki-map.html")).toBe(false);
    expect(wikiMapStays(server, "not a url")).toBe(false);
  });

  test("hears ready and a tapped page from its own origin only", () => {
    expect(wikiMapEvent(server, from({ type: "ready" }))).toEqual({ type: "ready" });
    expect(wikiMapEvent(server, from({ type: "focus", slug: "roadmap" }))).toEqual({ type: "focus", slug: "roadmap" });
    expect(wikiMapEvent(server, from({ type: "focus", slug: null }))).toEqual({ type: "focus", slug: null });
    expect(wikiMapEvent(server, from({ type: "focus", slug: 3 }))).toBeNull();
    expect(wikiMapEvent(server, from({ type: "ready" }, "https://evil.example.org/x"))).toBeNull();
    expect(wikiMapEvent(server, { url: `${server}/wiki-map.html`, data: "{" })).toBeNull();
  });

  test("a call is one script, its data as JSON", () => {
    const script = wikiMapScript({ type: "focus", slug: 'a"b' });
    expect(script).toBe('window.wikiMap&&window.wikiMap({"type":"focus","slug":"a\\"b"});true;');
  });
});
