import { describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

const cssFile = Bun.file(new URL("../src/layout.css", import.meta.url).pathname).text();

describe("what the list may anchor on (layout.css)", () => {
  test("a conversation's own row (a call's recap) always holds the place; only a message not drawn yet gives it up", async () => {
    const css = await cssFile;
    const selector = css
      .match(/\n(:where\(\.channel__messages\[data-anchor-drawn\]\)[^{]+)\{\s*overflow-anchor: none;/)?.[1]
      ?.trim();
    expect(selector).toBeTruthy();
    const doc = document;
    doc.body.innerHTML =
      '<div class="channel__messages" data-anchor-drawn><div class="cn-system" data-message-id="recap"></div>' +
      '<div class="ac-msg" data-message-id="skipped"></div><div class="ac-msg" data-message-id="drawn" data-sized></div></div>';
    const gives = (id: string) => doc.querySelector(`[data-message-id="${id}"]`)?.matches(selector ?? "");
    expect(gives("recap")).toBe(false);
    expect(gives("skipped")).toBe(true);
    expect(gives("drawn")).toBe(false);
  });

  test("a never-skipped row (one of the newest) keeps the place though not marked drawn", async () => {
    const css = await cssFile;
    const giveUp = css.match(/\n:where\(\.channel__messages\[data-anchor-drawn\]\)[^{]+\{[^}]*\}/)?.[0];
    const keep = css.match(/\n\.channel__messages \.ac-msg:is\(:hover[^{]+\{[^}]*overflow-anchor: auto;[^}]*\}/)?.[0];
    expect(giveUp).toBeTruthy();
    expect(keep).toBeTruthy();
    document.head.innerHTML = `<style>${giveUp}${keep}</style>`;
    document.body.innerHTML =
      '<div class="channel__messages" data-anchor-drawn><div class="ac-msg" data-message-id="old"></div>' +
      '<div class="ac-msg" data-message-id="new" data-newest></div></div>';
    const anchor = (id: string) =>
      getComputedStyle(document.querySelector(`[data-message-id="${id}"]`) as Element).getPropertyValue(
        "overflow-anchor",
      );
    expect(anchor("old")).toBe("none");
    expect(anchor("new")).toBe("auto");
    document.head.innerHTML = "";
  });
});
