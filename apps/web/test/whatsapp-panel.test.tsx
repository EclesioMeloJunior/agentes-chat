import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { WhatsAppAccount } from "@agenteschat/client";
import { cleanup, fireEvent, within } from "@testing-library/react";
import { createFakeApi, ORG_ID, seedState } from "./fake-api";
import { renderApp, screen, settle } from "./render";

afterEach(() => cleanup());

/**
 * Settings → Connectors' WhatsApp card (ADR 0274 and its addendum on several accounts): nothing without the service,
 * a name and then the QR to scan once someone links a phone, then each account under its name with its number, Rename
 * and Unlink, and one more phone beside it. CI's geometry check lays out each of these screens at 1280 and 320.
 */
const linked = (n: number, label: string, phone: string): WhatsAppAccount => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  label,
  state: "open",
  qr: null,
  qrExpiresAt: null,
  phone,
  reason: null,
});

async function open(accounts?: WhatsAppAccount[]) {
  const state = seedState();
  state.whatsApp = accounts ? { available: true, max: 5, accounts } : undefined;
  const api = createFakeApi(state);
  await renderApp(`/org/${ORG_ID}/settings/connectors`, { api });
  await settle(8);
  return state;
}

const card = () => {
  const panel = screen().queryByRole("region", { name: "WhatsApp" });
  if (!panel) throw new Error("no WhatsApp card");
  return panel;
};

/** Types a name into the open dialog and presses its main button. */
async function name(label: string, action: string) {
  const dialog = screen().getByRole("dialog");
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Nome" }), { target: { value: label } });
  fireEvent.click(within(dialog).getByRole("button", { name: action }));
  await settle(4);
}

describe("WhatsApp in Settings → Connectors", () => {
  test("a server without the WhatsApp service shows nothing of it", async () => {
    await open();
    expect(screen().queryByRole("region", { name: "WhatsApp" })).toBeNull();
  });

  test("not linked: Link a phone asks its name, then the QR to scan with its steps", async () => {
    const state = await open([]);
    const panel = card();
    expect(within(panel).getByText("Nenhum celular conectado ainda.")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Conectar um celular" }));
    await settle(2);
    await name("Ofertas", "Conectar um celular");
    expect(state.calls.find((c) => c.method === "whatsapp.add")?.args).toEqual([ORG_ID, "Ofertas"]);
    const qr = within(panel).getByRole("img", { name: "QR code para conectar o WhatsApp" });
    expect(qr.getAttribute("src")).toStartWith("data:image/png;base64,");
    expect(within(panel).getByText("Ofertas")).toBeTruthy();
    expect(within(panel).getByText("Escaneie este código com o celular")).toBeTruthy();
  });

  test("linked: one more phone beside it, the first one untouched", async () => {
    const state = await open([linked(1, "Ofertas", "5511988887777")]);
    const panel = card();
    expect(within(panel).getByText("+5511988887777")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Adicionar conta" }));
    await settle(2);
    await name("Monitor", "Conectar um celular");
    expect(state.calls.find((c) => c.method === "whatsapp.add")?.args).toEqual([ORG_ID, "Monitor"]);
    expect(within(panel).getByText("Ofertas")).toBeTruthy();
    expect(within(panel).getByText("+5511988887777")).toBeTruthy();
    expect(within(panel).getByText("Monitor")).toBeTruthy();
    expect(within(panel).getByRole("img", { name: "QR code para conectar o WhatsApp" })).toBeTruthy();
    expect(state.calls.some((c) => c.method === "whatsapp.remove" || c.method === "whatsapp.connect")).toBe(false);
  });

  test("a name another account has is refused in the dialog", async () => {
    await open([linked(1, "Ofertas", "5511988887777")]);
    fireEvent.click(within(card()).getByRole("button", { name: "Adicionar conta" }));
    await settle(2);
    await name("ofertas", "Conectar um celular");
    expect(
      within(screen().getByRole("dialog")).getByText("Já existe uma conta de WhatsApp com esse nome."),
    ).toBeTruthy();
  });

  test("two accounts: rename one, unlink the other after asking", async () => {
    const [first, second] = [linked(1, "Ofertas", "5511988887777"), linked(2, "Monitor", "5511977776666")];
    const state = await open([first, second]);
    const panel = card();
    fireEvent.click(within(panel).getAllByRole("button", { name: "Renomear" })[0] as HTMLElement);
    await settle(2);
    await name("Garimpei", "Salvar");
    expect(state.calls.find((c) => c.method === "whatsapp.rename")?.args).toEqual([ORG_ID, first.id, "Garimpei"]);
    expect(within(panel).getByText("Garimpei")).toBeTruthy();

    fireEvent.click(within(panel).getAllByRole("button", { name: "Desconectar" })[1] as HTMLElement);
    await settle(2);
    fireEvent.click(within(screen().getByRole("dialog")).getByRole("button", { name: "Desconectar" }));
    await settle(4);
    expect(state.calls.find((c) => c.method === "whatsapp.remove")?.args).toEqual([ORG_ID, second.id]);
    expect(within(panel).queryByText("Monitor")).toBeNull();
    expect(within(panel).getByText("+5511988887777")).toBeTruthy();
  });
});
