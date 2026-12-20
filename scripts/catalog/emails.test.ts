import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { EMAIL_SAMPLES } from "../../packages/engine/test/email-samples";
import { ART_BASE, EMAILS, renderSample, sampleFor } from "./emails";

const repo = resolve(import.meta.dir, "../..");
const storiesDir = join(repo, "apps/web/stories/emails");
const stories = readdirSync(storiesDir)
  .filter((f) => f.endsWith(".stories.tsx"))
  .flatMap((f) => [...readFileSync(join(storiesDir, f), "utf8").matchAll(/\bemail\("([^"]+)"\)/g)].map((m) => m[1]));

/** Every address the HTML loads from: `src`, each `srcset` candidate, `background`, and `url()` in any quoting. */
function addresses(html: string): string[] {
  const attributes = [...html.matchAll(/\b(src|srcset|background)=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].flatMap(
    (m) => {
      const value = m[2] ?? m[3] ?? m[4] ?? "";
      return m[1]?.toLowerCase() === "srcset" ? value.split(",").map((c) => c.trim().split(/\s+/)[0] ?? "") : [value];
    },
  );
  const urls = [...html.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi)].map(
    (m) => m[1] ?? m[2] ?? m[3] ?? "",
  );
  return [...attributes, ...urls];
}

describe("email stories", () => {
  // The engine's own test holds EMAIL_SAMPLES to every kind of `EmailTemplate`; a feedback is rendered apart.
  test("every kind of email the server sends has a story", () => {
    const kinds = new Set([...Object.values(EMAIL_SAMPLES).map((t) => t.kind), "feedback"]);
    const pictured = new Set<string>(Object.keys(EMAILS).map((id) => sampleFor(id, "en").kind));
    expect([...kinds].filter((k) => !pictured.has(k))).toEqual([]);
  });

  test("every email has one story, and every story an email", () => {
    expect([...stories].sort()).toEqual(Object.keys(EMAILS).sort());
  });

  test("the network check finds an address in every form", () => {
    const html = `<img src=a.png srcset="b.png 1x, c.png 2x"><td background='d.png'><style>x{y:url(e.png) url( "f.woff2" )}</style>`;
    expect(addresses(html)).toEqual(["a.png", "b.png", "c.png", "d.png", "e.png", "f.woff2"]);
  });

  test("pictures and the font come from the repository's own files", () => {
    for (const id of Object.keys(EMAILS)) {
      const html = renderSample(id, "de");
      expect(html).not.toMatch(/undefined|NaN/);
      for (const url of addresses(html)) {
        expect(url.startsWith(ART_BASE)).toBe(true);
        expect(existsSync(join(repo, "apps/web/public", url))).toBe(true);
      }
    }
  });
});
