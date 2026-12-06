import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { fakeMicrophone } from "@agenteschat/ui/testing";
import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { createFakeApi, ENG_ID, ORG_ID, seedState } from "./fake-api";
import { renderApp, screen, settle } from "./render";

/** The microphone where nothing turns voice into text yet (`speechState`): it shows, and the first press asks. */

let restore = () => {};
afterEach(() => {
  cleanup();
  restore();
  restore = () => {};
  localStorage.clear();
});

const open = async (state: ReturnType<typeof seedState>) => {
  const api = createFakeApi(state);
  await renderApp(`/org/${ORG_ID}/c/${ENG_ID}`, { api });
  await settle(5);
  return state;
};
const press = () =>
  act(async () => {
    fireEvent.pointerDown(screen().getByRole("button", { name: "Gravar áudio" }), { button: 0 });
    fireEvent.pointerUp(window);
  });
const recording = () => screen().queryByRole("button", { name: "Pausar" });

describe("the microphone with no engine on the server", () => {
  test("a member asks the owner by name, and the next press records at once", async () => {
    restore = fakeMicrophone();
    const state = await open(
      seedState({ media: { speechState: "none", speechOwner: { userId: "u-joao", name: "João" } } }),
    );
    await press();
    await settle();
    const dialog = screen().getByRole("dialog", { name: "A voz ainda não está ligada aqui" });
    expect(dialog.textContent).toContain("Os agentes só vão ouvir quando João escolher");
    await act(async () => fireEvent.click(screen().getByRole("button", { name: "Pedir para João" })));
    await settle();
    expect(state.calls.some((c) => c.method === "notifications.askAdmins")).toBe(true);
    expect(screen().queryByRole("dialog")).toBeNull();
    expect(recording()).toBeNull();
    await press();
    await act(() => Bun.sleep(150));
    expect(screen().queryByRole("dialog")).toBeNull();
    expect(recording()).not.toBeNull();
  });

  test("Record anyway starts the take the person pressed for", async () => {
    restore = fakeMicrophone();
    await open(seedState({ media: { speechState: "none", speechOwner: null } }));
    await press();
    await settle();
    expect(screen().getByRole("dialog").textContent).toContain("quem cuida deste servidor");
    // Nobody to ask by name: no Ask button.
    expect(screen().queryByRole("button", { name: /Pedir para/ })).toBeNull();
    await act(async () => fireEvent.click(screen().getByRole("button", { name: "Gravar mesmo assim" })));
    await act(() => Bun.sleep(150));
    expect(recording()).not.toBeNull();
  });

  const LOCAL = {
    fit: "fits" as const,
    memoryBytes: 16 * 2 ** 30,
    freeDiskBytes: 100 * 2 ** 30,
    needDiskBytes: 2 * 2 ** 30,
    sizeBytes: 773369957,
    status: { state: "off" as const },
  };
  const owner = (local?: typeof LOCAL | (Omit<typeof LOCAL, "fit"> & { fit: "memory" })) =>
    seedState({
      media: { speechState: "none", speechOwner: { userId: "u-walter", name: "Walter" } },
      speechKey: { provider: null, hint: null, state: "off", envProviders: [] },
      ...(local ? { speechLocal: local } : {}),
    });
  /** A choice's fields show only while it is the chosen one; the others' wait hidden in the same place. */
  const shown = (el: Element) => el.closest("[inert]") === null;
  const way = (name: RegExp) => screen().getByRole("radio", { name });
  const HERE = /^Seu próprio servidor/;
  const PROVIDER = /^Um provedor/;

  test("the server's owner chooses a provider right there, and only its key field shows", async () => {
    restore = fakeMicrophone();
    await open(owner());
    await press();
    await settle();
    expect(screen().getByRole("dialog", { name: "Escolha o que transforma a voz em texto" })).toBeTruthy();
    // Nothing runs on this server's own computer here: a provider is the first choice.
    expect(screen().queryByRole("radio", { name: HERE })).toBeNull();
    expect(way(PROVIDER).getAttribute("aria-checked")).toBe("true");
    expect(shown(screen().getByLabelText("Chave da AssemblyAI"))).toBe(true);
    expect(shown(screen().getByLabelText("Endereço do servidor"))).toBe(false);
    const key = screen().getByLabelText("Chave da AssemblyAI");
    fireEvent.change(key, { target: { value: "aai-key-12345678" } });
    await act(async () =>
      fireEvent.click(within(key.parentElement as HTMLElement).getByRole("button", { name: "Testar" })),
    );
    await settle();
    expect(screen().getByRole("dialog", { name: "As mensagens de voz estão ligadas" })).toBeTruthy();
    await act(async () => fireEvent.click(screen().getByRole("button", { name: "Gravar uma mensagem" })));
    await act(() => Bun.sleep(150));
    expect(recording()).not.toBeNull();
  });

  test("your own server is the first choice when the model fits, and only it offers the download", async () => {
    restore = fakeMicrophone();
    const state = await open(owner(LOCAL));
    await press();
    await settle();
    const dialog = screen().getByRole("dialog", { name: "Escolha o que transforma a voz em texto" });
    expect(way(HERE).getAttribute("aria-checked")).toBe("true");
    expect(dialog.textContent).toContain("Parakeet, um download de 738 MB");
    const download = screen().getByRole("button", { name: "Baixar e ligar" });
    expect(shown(download)).toBe(true);
    // No key asked for a provider nobody chose.
    expect(shown(screen().getByLabelText("Chave da AssemblyAI"))).toBe(false);

    await act(async () => fireEvent.click(way(PROVIDER)));
    expect(shown(download)).toBe(false);
    expect(shown(screen().getByLabelText("Chave da AssemblyAI"))).toBe(true);

    await act(async () => fireEvent.click(way(HERE)));
    await act(async () => fireEvent.click(download));
    await settle();
    expect(state.calls.some((c) => c.method === "system.installSpeechLocal")).toBe(true);
    expect(screen().getByRole("dialog", { name: "As mensagens de voz estão ligadas" })).toBeTruthy();
    await act(async () => fireEvent.click(screen().getByRole("button", { name: "Gravar uma mensagem" })));
    await act(() => Bun.sleep(150));
    expect(recording()).not.toBeNull();
  });

  test("a computer too small says so in numbers where the model would be chosen, and a provider comes first", async () => {
    restore = fakeMicrophone();
    await open(owner({ ...LOCAL, fit: "memory", memoryBytes: 4 * 2 ** 30 }));
    await press();
    await settle();
    expect(way(HERE).textContent).toContain("Precisa de 8 GB de memória, e este computador tem 4 GB");
    expect(way(HERE).hasAttribute("disabled")).toBe(true);
    expect(way(PROVIDER).getAttribute("aria-checked")).toBe("true");
    expect(screen().queryByRole("button", { name: "Baixar e ligar" })).toBeNull();
    expect(shown(screen().getByLabelText("Chave da AssemblyAI"))).toBe(true);
  });

  test("the dialog and Configurações › Voz are one component", async () => {
    restore = fakeMicrophone();
    await open(owner(LOCAL));
    await press();
    await settle();
    const inDialog = screen().getByRole("dialog").querySelector(".voice-setup");
    expect(inDialog).not.toBeNull();
    cleanup();
    await renderApp(`/org/${ORG_ID}/settings/voice`, { api: createFakeApi(owner(LOCAL)) });
    await settle(6);
    const onPage = screen().getByRole("region", { name: "Mensagens de voz" }).querySelector(".voice-setup");
    const shape = (el: Element | null | undefined) => el?.innerHTML.replace(/\s(id|for)="[^"]*"/g, "");
    expect(shape(onPage)).toBe(shape(inDialog));
  });

  test("an older server without the state keeps the microphone hidden with no engine", async () => {
    await open(seedState());
    expect(screen().queryByRole("button", { name: "Gravar áudio" })).toBeNull();
  });
});
