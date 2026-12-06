import { afterEach, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { createFakeApi, ENG_ID, GENERAL_ID, ORG_ID, seedState } from "./fake-api";
import { renderApp, screen, settle } from "./render";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

test("Threads: one picked, Selecionar todas picks every listed thread, and Fechar closes them all", async () => {
  const api = createFakeApi(seedState());
  const base = { channelId: ENG_ID, firstMessageId: "m1", lastMessageId: "m1" };
  const titles = ["Deploy da sexta", "Relatório de vendas", "Bug no login"];
  for (const title of titles) await api.threads.create(ORG_ID, { ...base, title });
  await renderApp(`/org/${ORG_ID}/threads`, { api });
  await settle(6);

  await act(async () => fireEvent.click(screen().getByRole("checkbox", { name: "Selecionar Deploy da sexta" })));
  const bar = screen().getByRole("toolbar", { name: "Threads selecionadas" });
  expect(within(bar).getByText("1 selecionada")).toBeTruthy();
  const all = within(bar).getByRole("checkbox", { name: /Selecionar todas as 3/ });
  expect(all.getAttribute("aria-checked")).toBe("mixed");
  await act(async () => fireEvent.click(all));
  expect(within(bar).getByText("3 selecionadas")).toBeTruthy();
  // All picked: the box is checked.
  expect(all.getAttribute("aria-checked")).toBe("true");

  await act(async () => fireEvent.click(within(bar).getByRole("button", { name: /^Fechar/ })));
  await settle(4);
  const listed = (await api.threads.list(ORG_ID, { tab: "all" })).threads.filter((x) => titles.includes(x.title ?? ""));
  expect(listed.map((x) => x.state)).toEqual(["closed", "closed", "closed"]);
});

test("Threads: while picking, a place's box picks its threads at once, and a row's box shows when the row has the keyboard", async () => {
  const api = createFakeApi(seedState());
  const at = (channelId: string) => ({ channelId, firstMessageId: "m1", lastMessageId: "m1" });
  await api.threads.create(ORG_ID, { ...at(ENG_ID), title: "Deploy da sexta" });
  await api.threads.create(ORG_ID, { ...at(ENG_ID), title: "Bug no login" });
  await api.threads.create(ORG_ID, { ...at(GENERAL_ID), title: "Almoço de sexta" });
  await renderApp(`/org/${ORG_ID}/threads`, { api });
  await settle(6);

  // Nothing picked: no place's box yet.
  expect(document.querySelector(".threads-group__all")).toBeNull();
  // The row holds the keyboard: its box is what shows in the face's place (`:has(:focus-visible)` in threads.css).
  const css = await Bun.file(new URL("../src/pages/threads.css", import.meta.url)).text();
  expect(css).toContain(".thread-row:has(:focus-visible) .thread-row__check");

  await act(async () => fireEvent.click(screen().getByRole("checkbox", { name: "Selecionar Almoço de sexta" })));
  const eng = screen().getByRole("region", { name: "#eng" });
  const box = within(eng).getByRole("checkbox", { name: "Selecionar as 2 threads de #eng" });
  expect(box.getAttribute("aria-checked")).toBe("false");
  await act(async () => fireEvent.click(box));
  const bar = screen().getByRole("toolbar", { name: "Threads selecionadas" });
  expect(within(bar).getByText("3 selecionadas")).toBeTruthy();
  expect(box.getAttribute("aria-checked")).toBe("true");
  // Pressed again, it leaves that place's threads and keeps the rest.
  await act(async () => fireEvent.click(box));
  expect(within(bar).getByText("1 selecionada")).toBeTruthy();
});

test("Threads: closing one whose agent waits on an answer asks about its work first, as the task manager lists it", async () => {
  const api = createFakeApi(seedState());
  const base = { channelId: ENG_ID, firstMessageId: "m1", lastMessageId: "m1" };
  await api.threads.create(ORG_ID, { ...base, title: "Deploy da sexta", wait: "input" } as Parameters<
    typeof api.threads.create
  >[1]);
  await renderApp(`/org/${ORG_ID}/threads`, { api });
  await settle(6);

  await act(async () => fireEvent.click(screen().getByRole("checkbox", { name: "Selecionar Deploy da sexta" })));
  const bar = screen().getByRole("toolbar", { name: "Threads selecionadas" });
  await act(async () => fireEvent.click(within(bar).getByRole("button", { name: /^Fechar/ })));
  const ask = screen().getByRole("dialog", { name: /Deploy da sexta/ });
  await act(async () => fireEvent.click(within(ask).getByRole("button", { name: "Deixar terminar e fechar" })));
  await settle(4);
  const [listed] = (await api.threads.list(ORG_ID, { tab: "all" })).threads;
  expect(listed?.state).toBe("closed");
});
