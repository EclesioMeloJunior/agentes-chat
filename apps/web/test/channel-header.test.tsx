import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { createFakeApi, ENG_ID, ORG_ID, seedState } from "./fake-api";
import { openChannelSettings, renderApp, screen, settle } from "./render";

afterEach(() => cleanup());

const open = async () => {
  const api = createFakeApi(seedState());
  api.pins = { list: async () => [], pin: async () => ({}) as never, unpin: async () => {} };
  await renderApp(`/org/${ORG_ID}/c/${ENG_ID}`, { api });
  await settle(8);
  return document.querySelector(".channel__header") as HTMLElement;
};

describe("the channel header", () => {
  test("the name and topic, then the search and the right column's toggle, with no faces", async () => {
    const header = await open();
    expect(within(header).getByRole("heading", { level: 1, name: "eng" })).toBeTruthy();
    expect(within(header).getByText("Código, erros e deploys")).toBeTruthy();
    // The name and the glyphs are an action line: the glyphs go under a name that can't keep its row beside them.
    const line = header.querySelector(":scope > .ac-actline.channel__line") as HTMLElement;
    expect(line.firstElementChild?.matches(".channel__head-text")).toBe(true);
    expect(line.lastElementChild?.matches(".channel__acts")).toBe(true);
    // Their clear plate at rest is the kit ghost's: no app rule draws it.
    for (const b of header.querySelectorAll(".channel__acts > .channel__icon"))
      expect([b.getAttribute("aria-label"), b.classList.contains("ac-btn--ghost")]).toEqual([
        b.getAttribute("aria-label"),
        true,
      ]);
    const icons = [...header.querySelectorAll<HTMLElement>(".channel__acts > .channel__icon")]
      .filter((b) => !b.classList.contains("channel__search-icon"))
      .map((b) => b.getAttribute("aria-label"));
    // Threads, pins and members are the column's sections; the settings and the rest are the name's menu.
    expect(icons).toEqual(["Detalhes"]);
    expect(within(header).getByRole("button", { name: "Buscar" })).toBeTruthy();
    expect(within(header).queryByRole("button", { name: "Configurações do canal" })).toBeNull();
    expect(within(header).queryByRole("button", { name: "Mais opções" })).toBeNull();
    expect(header.querySelectorAll(".ac-avatar")).toHaveLength(0);
    expect(within(header).queryByRole("link", { name: "Buscar nesta conversa" })).toBeNull();
  });

  test("the name opens the channel's menu, its right click's list, and Editar canal its settings", async () => {
    const header = await open();
    const name = within(header).getByRole("button", { name: "eng" });
    expect(name.getAttribute("aria-haspopup")).toBe("menu");
    name.focus();
    await act(async () => fireEvent.keyDown(name, { key: "Enter" }));
    await settle(4);
    const items = within(screen().getByRole("menu", { name: "eng" }))
      .getAllByRole("menuitem")
      .map((i) => i.textContent);
    expect(items).toContain("Editar canal");
    expect(items).toContain("Copiar link");
    await act(async () => fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" }));
    await settle(2);
    await openChannelSettings();
    expect(screen().getByRole("dialog", { name: /eng/ })).toBeTruthy();
  });
});
