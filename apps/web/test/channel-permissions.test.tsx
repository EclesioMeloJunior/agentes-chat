import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { createFakeApi, ENG_ID, ORG_ID, seedState } from "./fake-api";
import { openChannelSettings, renderApp, screen, settle } from "./render";

afterEach(() => cleanup());

const click = (el: Element) => act(async () => fireEvent.click(el));
const go = async (edit?: (state: ReturnType<typeof seedState>) => void) => {
  const state = seedState();
  edit?.(state);
  await renderApp(`/org/${ORG_ID}/c/${ENG_ID}`, { api: createFakeApi(state) });
  await settle(8);
  return state;
};
/** The dialog head's ⋯ (Radix: keyboard), and its menu. */
const openMore = async (dialog: HTMLElement) => {
  const button = within(dialog).getByRole("button", { name: "Mais opções" });
  button.focus();
  await act(async () => {
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.keyUp(button, { key: "Enter" });
  });
  await settle(2);
  return screen().getByRole("menu");
};
const openSettings = async () => {
  await openChannelSettings();
  await settle(3);
  return screen().getByRole("dialog", { name: "#eng" });
};

describe("channel permissions (ADR 0134)", () => {
  test("who manages it gets one page: its fields, then rows that open Permissões and Membros; leave, archive and delete in the ⋯ by the close", async () => {
    await go();
    const dialog = await openSettings();
    expect(within(dialog).queryByRole("navigation")).toBeNull();
    expect(within(dialog).getByLabelText("Nome")).toBeTruthy();
    // Each row says what it holds: the access, then the members.
    expect(within(dialog).getByRole("button", { name: /^Permissões.*Público/ })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /^Membros/ })).toBeTruthy();
    const menu = await openMore(dialog);
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["Sair do canal", "Arquivar canal", "Apagar canal"]);
    // Only deleting is red: archiving is undone any time.
    expect(items.map((i) => i.className.includes("danger"))).toEqual([false, false, true]);
  });

  test("a row's page has its title and a way back; Voltar and Esc both return to the fields", async () => {
    await go();
    const dialog = await openSettings();
    await click(within(dialog).getByRole("button", { name: /^Permissões/ }));
    await settle(3);
    expect(screen().getByRole("dialog", { name: "Permissões" })).toBeTruthy();
    expect(within(dialog).queryByLabelText("Nome")).toBeNull();
    // The ⋯ belongs to the channel's page, not to its parts.
    expect(within(dialog).queryByRole("button", { name: "Mais opções" })).toBeNull();
    await click(within(dialog).getByRole("button", { name: "Voltar" }));
    await settle(2);
    expect(within(dialog).getByLabelText("Nome")).toBeTruthy();
    await click(within(dialog).getByRole("button", { name: /^Membros/ }));
    await settle(3);
    expect(screen().getByRole("dialog", { name: "Membros" })).toBeTruthy();
    await act(async () => fireEvent.keyDown(document.activeElement ?? dialog, { key: "Escape" }));
    await settle(2);
    // Esc on a page goes back to the fields; the dialog stays open.
    expect(screen().getByRole("dialog", { name: "#eng" })).toBeTruthy();
    expect(within(screen().getByRole("dialog")).getByLabelText("Nome")).toBeTruthy();
  });

  test("while archiving runs, the ⋯ holding leave, archive and delete can't be pressed", async () => {
    const api = createFakeApi(seedState());
    let done = () => {};
    api.chat.archive = () => new Promise<void>((resolve) => (done = resolve));
    await renderApp(`/org/${ORG_ID}/c/${ENG_ID}`, { api });
    await settle(8);
    const dialog = await openSettings();
    const menu = await openMore(dialog);
    await click(within(menu).getByRole("menuitem", { name: "Arquivar canal" }));
    await settle(2);
    expect((within(dialog).getByRole("button", { name: "Mais opções" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => done());
  });

  test("Permissões: Todos first; Negar on Enviar mensagens saves an exception, Padrão takes it back", async () => {
    const state = await go();
    const dialog = await openSettings();
    await click(within(dialog).getByRole("button", { name: /^Permissões/ }));
    await settle(3);
    expect(dialog.textContent).toContain("Exceções valem só neste canal. Padrão segue os cargos do workspace.");
    const targets = within(dialog).getByRole("list", { name: "Cargos e pessoas com exceção" });
    expect(
      within(targets)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Todos"]);
    expect(dialog.textContent).toContain("Padrão: permitido pelo cargo Todos");
    const post = within(dialog).getByRole("radiogroup", { name: "Enviar mensagens para Todos" });
    await click(within(post).getByRole("radio", { name: "Negar" }));
    await settle(4);
    expect(state.calls.filter((c) => c.method === "chat.setPermission").map((c) => c.args.at(-1))).toEqual([
      { target: { type: "role", id: "role-everyone" }, allow: [], deny: ["post"] },
    ]);
    const after = within(dialog).getByRole("radiogroup", { name: "Enviar mensagens para Todos" });
    expect(within(after).getByRole("radio", { name: "Negar" }).getAttribute("aria-checked")).toBe("true");
    await click(within(after).getByRole("radio", { name: "Padrão" }));
    await settle(4);
    expect(
      state.calls
        .filter((c) => c.method === "chat.setPermission")
        .at(-1)
        ?.args.at(-1),
    ).toEqual({
      target: { type: "role", id: "role-everyone" },
      allow: [],
      deny: [],
    });
  });

  test("arrow keys move the three-state control at once and keep the focus on it while it saves", async () => {
    const state = await go();
    const dialog = await openSettings();
    await click(within(dialog).getByRole("button", { name: /^Permissões/ }));
    await settle(3);
    const post = within(dialog).getByRole("radiogroup", { name: "Enviar mensagens para Todos" });
    const inherit = within(post).getByRole("radio", { name: "Padrão" });
    inherit.focus();
    await act(async () => fireEvent.keyDown(inherit, { key: "ArrowRight" }));
    // The optimistic write reaches React in TanStack's setTimeout(0) notify, which act alone doesn't wait for.
    await settle(1);
    const allow = within(post).getByRole("radio", { name: "Permitir" });
    expect(allow.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement === allow).toBe(true);
    expect((allow as HTMLButtonElement).disabled).toBe(false);
    await settle(4);
    expect(state.calls.filter((c) => c.method === "chat.setPermission").map((c) => c.args.at(-1))).toEqual([
      { target: { type: "role", id: "role-everyone" }, allow: ["post"], deny: [] },
    ]);
  });

  test("when the channel keeps me from sending, a quiet line stands where the composer was", async () => {
    await go((state) => {
      const eng = state.channels.find((c) => c.id === ENG_ID);
      if (eng) eng.can = { post: false, callAgents: true, manage: false };
    });
    expect(screen().getByText("Você não pode enviar mensagens neste canal")).toBeTruthy();
    expect(screen().queryByRole("combobox", { name: "Mensagem para #eng" })).toBeNull();
  });

  test("the members column: its groups are its sections, under the channel's recent files, with no title over them", async () => {
    await go();
    const column = document.querySelector(".members-side") as HTMLElement;
    expect(within(column).queryByRole("heading", { name: "Membros" })).toBeNull();
    // The seeded files are #eng's: they come first, the groups under them.
    const files = within(column).getByRole("region", { name: "Arquivos recentes" });
    const groups = column.querySelector(".members-side__groups") as HTMLElement;
    expect(files.compareDocumentPosition(groups) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(column).queryByText("Quem pode ver este canal")).toBeNull();
  });

  test("Membros says who the list is by access: open to the workspace when public, who can see it otherwise", async () => {
    await go();
    let dialog = await openSettings();
    await click(within(dialog).getByRole("button", { name: /^Membros/ }));
    await settle(3);
    expect(within(dialog).getByText("Aberto para todo o workspace")).toBeTruthy();
    expect(within(dialog).queryByText("Quem pode ver este canal")).toBeNull();
    cleanup();
    await go((state) => {
      const eng = state.channels.find((c) => c.id === ENG_ID);
      if (eng) eng.visibility = "private";
    });
    dialog = await openSettings();
    await click(within(dialog).getByRole("button", { name: /^Membros/ }));
    await settle(3);
    expect(within(dialog).getByText("Quem pode ver este canal")).toBeTruthy();
    expect(within(dialog).queryByText("Aberto para todo o workspace")).toBeNull();
  });
});
