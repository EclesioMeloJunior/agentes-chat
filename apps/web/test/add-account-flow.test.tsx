import { afterEach, describe, expect, test } from "bun:test";
import type { AiAccounts, AiComputer, MachineAccount } from "@agenteschat/client";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { ADA_ID, ATLAS_ID, createFakeApi, fakeMachinesOf, ORG_ID, seedState } from "./fake-api";
import { shownText } from "./hint";
import { renderApp, screen, settle } from "./render";

/*
 * Add account (Settings › AI accounts) once every agent thinks: one more account in three screens (the maker, its
 * sign-in, done), and "Add another" straight back to the sign-in. Five Claude accounts are one Add account, one Claude,
 * then per account one sign-in and one paste (the paste is the sign-in's own field), with no tab left open.
 */

afterEach(() => cleanup());

const click = async (el: Element) => {
  await act(async () => fireEvent.click(el));
  await settle(4);
};

const MAC: AiComputer = {
  machineId: "machine_1",
  name: "MacBook",
  online: true,
  mine: true,
  canAdd: true,
  keys: true,
  brains: { claude_code: true, codex: true },
  shares: { claude_code: true, codex: true, key: true },
};

const claude = (n: number, over: Partial<MachineAccount> = {}): MachineAccount => ({
  id: `acct_${n}`,
  kind: "claude_code",
  label: `Claude ${n}`,
  email: `walt${n}@example.com`,
  plan: "max",
  status: "active",
  ownerId: "u-walter",
  ownerName: "Walter",
  mine: true,
  usedBy: [],
  usage: null,
  provider: null,
  keyHint: null,
  ...over,
});

const FIRST: AiAccounts["accounts"][number] = {
  ...claude(1),
  usedBy: ["Ada", "Atlas"],
  machineId: "machine_1",
  computer: "MacBook",
  shared: true,
};

/** The sign-in tab: opened on the click, sent to Claude's page, closed by the app once the sign-in ends. */
function popup() {
  const tab = {
    closed: false,
    opener: {},
    location: {
      href: "",
      replace(url: string) {
        this.href = url;
      },
    },
    close() {
      tab.closed = true;
    },
  };
  return tab;
}

async function withTab(run: () => Promise<void>) {
  const tab = popup();
  const realOpen = window.open;
  window.open = (() => tab) as unknown as typeof window.open;
  try {
    await run();
  } finally {
    window.open = realOpen;
  }
  return tab;
}

/** Walter, whose agents all think with his first Claude account, opens Add account. */
async function addAccount() {
  const state = seedState();
  for (const a of state.agents) a.ownerUserId = "u-walter";
  state.aiStatus = { any: true, agents: state.agents.map((a) => ({ agentId: a.id, state: "ready" as const })) };
  const api = createFakeApi(state);
  const machines = fakeMachinesOf.get(api);
  const row = (id: string) => {
    const a = state.agents.find((x) => x.id === id);
    return { id, name: a?.name ?? "", handle: a?.handle ?? "" };
  };
  machines?.pair({ id: "machine_1", name: "MacBook", agents: [row(ADA_ID), row(ATLAS_ID)] });
  machines?.setAiAccounts({ accounts: [FIRST], computers: [MAC] });
  await renderApp(`/org/${ORG_ID}/settings/keys`, { api });
  await settle(6);
  await click(screen().getByRole("button", { name: "Adicionar conta" }));
  const dialog = screen().getAllByRole("dialog").at(-1) as HTMLElement;
  return { state, machines, dialog };
}

const calls = (state: ReturnType<typeof seedState>, method: string) => state.calls.filter((c) => c.method === method);

describe("Add account: one more account, then another", () => {
  test("the makers one line each, a new sign-in (never the one already there), the tab closed, then Add another", async () => {
    const { state, machines, dialog } = await addAccount();
    expect(within(dialog).getByRole("heading", { name: "Adicionar uma conta de IA" })).toBeTruthy();
    expect(dialog.querySelector(".arrival-opts .ac-optrow__desc, .arrival-opts .ac-optrow__side")).toBeNull();
    await click(within(dialog).getByRole("button", { name: "Claude" }));
    // Never "Sign in again" to the one already there: this is one more. Claude takes the browser's account, said once.
    expect(within(dialog).queryByRole("button", { name: "Entrar de novo" })).toBeNull();
    expect(shownText(dialog)).toContain("Você já tem walt1@example.com aqui.");
    machines?.endLogin("login_1", { state: "done", account: claude(2) });
    const tab = await withTab(() => click(within(dialog).getByRole("button", { name: "Entrar com Claude" })));
    await settle(8);
    expect(calls(state, "machines.beginAccountLogin").map((c) => c.args)).toEqual([
      [ORG_ID, "machine_1", "claude_code"],
    ]);
    // Signed in: its tab is closed, and nobody moved onto it.
    expect(tab.closed).toBe(true);
    expect(calls(state, "agents.setBrain")).toHaveLength(0);
    expect(within(dialog).getByRole("heading", { name: "walt2@example.com está conectada" })).toBeTruthy();
    expect(shownText(dialog)).toContain("No limite, os agentes passam para a próxima conta.");
    // Add another: straight to the next sign-in, one click.
    await click(within(dialog).getByRole("button", { name: "Adicionar outra conta Claude" }));
    machines?.endLogin("login_2", { state: "done", account: claude(3) });
    await withTab(() => click(within(dialog).getByRole("button", { name: "Entrar com Claude" })));
    await settle(8);
    expect(calls(state, "machines.beginAccountLogin")).toHaveLength(2);
    expect(within(dialog).getByRole("heading", { name: "walt3@example.com está conectada" })).toBeTruthy();
  });

  test("an API key: its own steps in this same dialog, saved there for the agents, Back to the choices", async () => {
    const { state, dialog } = await addAccount();
    await click(within(dialog).getByRole("button", { name: "Chave de API" }));
    // Never Connect's dialog over it: the same one, on the key's steps.
    expect(screen().getAllByRole("dialog")).toHaveLength(1);
    expect(within(dialog).getByRole("heading", { name: "Adicionar uma chave de API" })).toBeTruthy();
    expect(within(dialog).getByRole("combobox", { name: "Provedor" })).toBeTruthy();
    // Back leads to the choices, and the key again to its steps.
    await click(within(dialog).getByRole("button", { name: "Voltar" }));
    expect(within(dialog).getByRole("button", { name: "Chave de API" })).toBeTruthy();
    await click(within(dialog).getByRole("button", { name: "Chave de API" }));
    const field = within(dialog).getByPlaceholderText(/^sk-ant-/);
    await act(async () => fireEvent.change(field, { target: { value: `sk-ant-api03-${"x".repeat(40)}` } }));
    await click(within(dialog).getByRole("button", { name: "Salvar chave" }));
    await settle(6);
    expect(calls(state, "agents.addCredential")).toHaveLength(1);
    // Saved: its own screen says whom it thinks for (the workspace's key is another one, with the way to switch), and
    // Done closes; nobody's AI moved without being asked.
    expect(within(dialog).getByRole("heading", { name: "Chave Claude salva" })).toBeTruthy();
    expect(within(dialog).getByRole("status").textContent).toContain("Seus agentes ainda pensam com Claude da Acme.");
    expect(within(dialog).getByRole("button", { name: "Usar esta chave para todos" })).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Voltar" })).toBeNull();
    expect(calls(state, "agents.setBrain")).toHaveLength(0);
    await click(within(dialog).getByRole("button", { name: "Pronto" }));
    expect(screen().queryAllByRole("dialog")).toHaveLength(0);
  });

  test("a key its provider refuses: a screen that says why and where to fix it, then Try again on an empty field", async () => {
    const { state, dialog } = await addAccount();
    state.keyRefusal = "provider_key_no_credit";
    state.keyRefusalParams = { provider: "Claude", said: "credit balance is too low" };
    const before = state.credentials.length;
    await click(within(dialog).getByRole("button", { name: "Chave de API" }));
    await act(async () =>
      fireEvent.change(within(dialog).getByPlaceholderText(/^sk-ant-/), {
        target: { value: `sk-ant-api03-${"x".repeat(40)}` },
      }),
    );
    await click(within(dialog).getByRole("button", { name: "Salvar chave" }));
    await settle(6);
    expect(within(dialog).getByRole("heading", { name: "A chave não funcionou" })).toBeTruthy();
    const why = within(dialog).getByRole("alert");
    expect(why.textContent).toContain("Claude diz que esta chave está sem crédito.");
    expect(why.textContent).toContain("Claude disse: credit balance is too low");
    expect(within(why).getByRole("link", { name: "Abrir platform.claude.com" }).getAttribute("href")).toBe(
      "https://platform.claude.com/settings/billing",
    );
    // The night stays, its trail broken: nothing was kept, and no way back past it but trying again.
    expect(dialog.querySelector('.team-scene__trail[data-state="failed"]')).not.toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Voltar" })).toBeNull();
    expect(state.credentials).toHaveLength(before);
    await click(within(dialog).getByRole("button", { name: "Tentar de novo" }));
    expect(within(dialog).getByRole("heading", { name: "Adicionar uma chave de API" })).toBeTruthy();
    expect((within(dialog).getByPlaceholderText(/^sk-ant-/) as HTMLInputElement).value).toBe("");
    expect(within(dialog).getByRole("combobox", { name: "Provedor" }).textContent).toBe("Claude");
  });

  test("from Connect an AI: once the team woke, its end offers another account of that maker, straight to its sign-in", async () => {
    const state = seedState();
    for (const a of state.agents) a.ownerUserId = "u-walter";
    state.aiStatus = {
      any: false,
      agents: state.agents.map((a) => ({ agentId: a.id, state: "no_ai" as const, reason: "no_key" as const })),
    };
    const api = createFakeApi(state);
    const machines = fakeMachinesOf.get(api);
    const row = (id: string) => {
      const a = state.agents.find((x) => x.id === id);
      return { id, name: a?.name ?? "", handle: a?.handle ?? "" };
    };
    machines?.pair({ id: "machine_1", name: "MacBook", agents: [row(ADA_ID), row(ATLAS_ID)] });
    machines?.setAiAccounts({ accounts: [], computers: [MAC] });
    await renderApp(`/org/${ORG_ID}/settings/keys`, { api });
    await settle(6);
    await click(screen().getByRole("button", { name: "Adicionar conta" }));
    const team = screen().getAllByRole("dialog").at(-1) as HTMLElement;
    expect(shownText(team)).toContain("Conectar uma IA para o time");
    await click(within(team).getByRole("button", { name: "Claude" }));
    machines?.endLogin("login_1", { state: "done", account: claude(1) });
    await withTab(() => click(within(team).getByRole("button", { name: "Entrar com Claude" })));
    await settle(8);
    expect(shownText(team)).toContain("O time acordou");
    await click(within(team).getByRole("button", { name: "Adicionar outra conta Claude" }));
    const next = screen().getAllByRole("dialog").at(-1) as HTMLElement;
    expect(within(next).getByRole("button", { name: "Entrar com Claude" })).toBeTruthy();
    expect(within(next).queryByRole("button", { name: "Entrar de novo" })).toBeNull();
  });
});
