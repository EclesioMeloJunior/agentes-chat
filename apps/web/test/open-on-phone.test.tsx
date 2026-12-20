import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { ApiError } from "@agenteschat/client";
import { connectLink } from "@agenteschat/client/lib/server";
import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { encode } from "uqr";
import { createFakeApi, ORG_ID, seedState } from "./fake-api";
import { renderApp, screen, settle, showIn } from "./render";

afterEach(() => {
  cleanup();
  setSystemTime();
});

const click = (el: Element) => act(async () => fireEvent.click(el));
/** On agentes.chat's own servers: the iPhone beta and Google Play. */
const APP_STEP = "Instale o app agentes no celular.TestFlightGoogle Play";
/** On any other server: Google Play, and the App Store still to come. */
const APP_STEP_OWN_SERVER = "Instale o app agentes no celular.App StoreEm breveGoogle Play";

/** Configurações › Sua conta → Abrir em outro dispositivo (its Celular tab first). */
async function openPhoneDialog(state: ReturnType<typeof seedState>) {
  const app = await renderApp(`/org/${ORG_ID}/settings/account`, { api: createFakeApi(state) });
  await settle(6);
  await click(screen().getByRole("button", { name: /^Abrir em outro dispositivo/ }));
  await settle(4);
  return Object.assign(screen().getByRole("dialog", { name: "Abrir em outro dispositivo" }), { app });
}

describe("Abrir no celular", () => {
  test("a QR code of the connect link with a fresh sign-in, how long it lasts and what to do", async () => {
    const state = seedState();
    const dialog = await openPhoneDialog(state);
    expect(state.calls.filter((c) => c.method === "account.phoneSignIn")).toHaveLength(1);

    const qr = within(dialog).getByRole("img", { name: "QR code para entrar no app agentes" });
    const expected = encode(connectLink("https://app.agentes.chat", { token: "tok-1" }), { ecc: "M", border: 2 });
    expect(qr.getAttribute("viewBox")).toBe(`0 0 ${expected.size} ${expected.size}`);
    const modules = qr.querySelector("path")?.getAttribute("d")?.match(/M/g)?.length;
    expect(modules).toBe(expected.data.flat().filter(Boolean).length);

    expect(dialog.textContent).toMatch(/Vale por [23]:\d\d/);
    expect(
      within(dialog)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([APP_STEP, "Aponte a câmera do celular para o código."]);
    // Where to get our phone app: a link each, nothing disabled.
    const app = within(dialog).getAllByRole("listitem")[0] as HTMLElement;
    expect(
      within(app)
        .getAllByRole("link")
        .map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["TestFlight", "https://testflight.apple.com/join/f5QtGMkg"],
      ["Google Play", "https://play.google.com/store/apps/details?id=chat.agentes.app"],
    ]);
    expect(within(app).queryAllByRole("button")).toEqual([]);
    expect(dialog.textContent).toContain("Quem escanear este código entra na sua conta.");
  });

  test("on a tailnet, installing Tailscale comes before scanning", async () => {
    const state = seedState();
    state.phoneServer = "https://box.tail1234.ts.net";
    state.instance = { cloud: false };
    const dialog = await openPhoneDialog(state);
    expect(
      within(dialog)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      APP_STEP_OWN_SERVER,
      "Instale o Tailscale no celular e entre com a mesma conta do Tailscale deste servidor. App Store · Google Play",
      "Aponte a câmera do celular para o código.",
    ]);
    // No iPhone beta outside agentes.chat's own servers: the App Store disabled, Google Play a link.
    const [app, tailscale] = within(dialog).getAllByRole("listitem") as [HTMLElement, HTMLElement];
    expect(
      within(app)
        .getAllByRole("button")
        .map((b) => [b.textContent, (b as HTMLButtonElement).disabled]),
    ).toEqual([["App StoreEm breve", true]]);
    expect(within(app).getByRole("link", { name: "Google Play" }).getAttribute("href")).toBe(
      "https://play.google.com/store/apps/details?id=chat.agentes.app",
    );
    expect(within(tailscale).getByRole("link", { name: "Google Play" }).getAttribute("href")).toBe(
      "https://play.google.com/store/apps/details?id=com.tailscale.ipn",
    );
  });

  test("the longest store marks (Dutch), beside the Tailscale step, for the layout check", async () => {
    const state = seedState();
    state.phoneServer = "https://box.tail1234.ts.net";
    state.instance = { cloud: false };
    const dialog = await openPhoneDialog(state);
    await showIn(dialog.app.services, "nl");
    const app = within(dialog).getAllByRole("listitem")[0] as HTMLElement;
    expect(
      [...within(app).getAllByRole("button"), ...within(app).getAllByRole("link")].map((b) => b.textContent),
    ).toEqual(["App StoreBinnenkort", "Google Play"]);
  });

  test("a server only its own computer answers at: how to turn on access, never a QR code that opens nothing", async () => {
    const state = seedState();
    state.phoneServer = "http://127.0.0.1:4310";
    const dialog = await openPhoneDialog(state);
    expect(within(dialog).queryByRole("img", { name: "QR code para entrar no app agentes" })).toBeNull();
    expect(dialog.textContent).toContain("o celular não chega a ele");
    expect(dialog.textContent).toContain("Acessar pelo celular e pela equipe");
    expect(within(dialog).queryByRole("button", { name: "Abrir Servidor neste Mac" })).toBeNull();
    cleanup();
    // In the app that runs it, on that computer: the switch's tab one click away, its path gone from the words.
    const win = window as { __agentesDesktop?: unknown; __TAURI_INTERNALS__?: unknown };
    const asked: Record<string, unknown>[] = [];
    win.__agentesDesktop = { version: "0.20.0", settings: 1 };
    win.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: { request?: Record<string, unknown> }) => {
        if (cmd !== "this_mac" || !args.request) return {};
        asked.push(args.request);
        return args.request.kind === "status" ? { orgs: [], agentsHere: true, local: true } : {};
      },
    };
    try {
      const inApp = await openPhoneDialog(state);
      // In the app on that computer: the fact and its button on one line, no box and no second line.
      expect(inApp.textContent).toContain("Este servidor só abre no computador onde ele roda");
      expect(inApp.querySelector(".ac-alert")).toBeNull();
      expect(inApp.textContent).not.toContain("Configurações");
      await click(within(inApp).getByRole("button", { name: "Abrir Servidor neste Mac" }));
      expect(asked).toContainEqual({ kind: "settings", section: "server", focus: "reach" });
    } finally {
      delete win.__agentesDesktop;
      delete win.__TAURI_INTERNALS__;
    }
  });

  test("another computer: the code to type there, the link to copy, and its own sign-in", async () => {
    const state = seedState();
    const dialog = await openPhoneDialog(state);
    await act(async () => fireEvent.mouseDown(within(dialog).getByRole("tab", { name: "Computador" }), { button: 0 }));
    await settle(4);
    // Its own sign-in: trading the phone's QR code leaves this one standing.
    expect(state.calls.filter((c) => c.method === "account.phoneSignIn")).toHaveLength(2);
    expect(within(dialog).queryByRole("img", { name: "QR code para entrar no app agentes" })).toBeNull();
    expect(dialog.textContent).toContain("ABCD-EFGH");
    expect(dialog.textContent).toMatch(/Vale por [23]:\d\d/);
    expect(
      within(dialog)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "No outro computador, abra app.agentes.chat.",
      "Escolha Tem um código? e digite este código. Ou copie o link e abra lá.",
    ]);
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    });
    await click(within(dialog).getByRole("button", { name: "Copiar link" }));
    await settle(2);
    // The token rides in the fragment only: never in a query a server or a link preview would read.
    expect(copied).toEqual(["https://app.agentes.chat/desktop/handover#token=tok-2"]);
    expect(dialog.textContent).toContain("Quem tiver este código ou link entra na sua conta.");
  });

  test("an account with no password is offered one there, which opens Adicionar uma senha", async () => {
    const state = seedState();
    if (state.me) state.me.user.hasPassword = false;
    const dialog = await openPhoneDialog(state);
    await act(async () => fireEvent.mouseDown(within(dialog).getByRole("tab", { name: "Computador" }), { button: 0 }));
    await settle(4);
    await click(within(dialog).getByRole("button", { name: "adicione uma senha" }));
    await settle(4);
    expect(screen().queryByRole("dialog", { name: "Abrir em outro dispositivo" })).toBeNull();
    expect(screen().getByRole("dialog", { name: "Adicionar uma senha" })).toBeTruthy();
  });

  test("each tab keeps its sign-in while the dialog is open; reopening makes new ones", async () => {
    const state = seedState();
    const dialog = await openPhoneDialog(state);
    const mints = () => state.calls.filter((c) => c.method === "account.phoneSignIn").length;
    const show = async (name: string) => {
      await act(async () => fireEvent.mouseDown(within(dialog).getByRole("tab", { name }), { button: 0 }));
      await settle(4);
    };
    await show("Computador");
    await show("Celular");
    await show("Computador");
    expect(mints()).toBe(2);
    await click(within(dialog).getByRole("button", { name: "Fechar" }));
    await settle(2);
    await click(screen().getByRole("button", { name: /^Abrir em outro dispositivo/ }));
    await settle(4);
    expect(mints()).toBe(3);
  });

  test("past the hourly cap: when a new one can be made, and no Retry that would fail the same way", async () => {
    const state = seedState();
    state.phoneSignInError = new ApiError(
      429,
      "rate_limited",
      "Too many codes. Try again later.",
      undefined,
      1_500_000,
    );
    const dialog = await openPhoneDialog(state);
    expect(dialog.textContent).toContain(
      "Muitos códigos de entrada na última hora. Dá para gerar outro em 25 minutos.",
    );
    expect(within(dialog).queryByRole("button", { name: "Tentar de novo" })).toBeNull();
  });

  test("back on the tab after the code ran low, a new one takes its place", async () => {
    const state = seedState();
    await openPhoneDialog(state);
    const mints = () => state.calls.filter((c) => c.method === "account.phoneSignIn").length;
    // The renewal timer doesn't run in a hidden tab; showing the tab again is what renews.
    const showTab = () => act(async () => void window.dispatchEvent(new Event("visibilitychange")));
    setSystemTime(new Date(Date.now() + 100_000));
    await showTab();
    await settle(4);
    expect(mints()).toBe(1);
    setSystemTime(new Date(Date.now() + 70_000));
    await showTab();
    await settle(4);
    expect(mints()).toBe(2);
  });
});
