import { afterEach, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { createFakeApi, fakeMachinesOf, LODI_ID, ORG_ID, seedState, withRightHand } from "./fake-api";
import { renderApp, screen, settle } from "./render";

/**
 * Where the viewer's own Lodi works (ADR 0175, amendment of 2026-12-02): picked on its "Computador" row like any
 * agent's computer, the workspace's or one the viewer connected, each saying who else uses it.
 */

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

const WORKSPACE = { machineId: "m-server", name: "Server", online: true };
const MAC = { machineId: "m-mac", name: "MacBook da Ana", os: "darwin", online: true, audience: "owner" as const };
const OFFICE = {
  machineId: "m-pc",
  name: "PC do escritório",
  os: "windows",
  online: false,
  audience: "everyone" as const,
};

const computerRow = () => document.getElementById("rh-computer-status")?.closest(".settings-row") as HTMLElement;

async function open(place: Parameters<NonNullable<ReturnType<typeof fakeMachinesOf.get>>["setRightHandPlace"]>[0]) {
  const state = withRightHand(seedState());
  const api = createFakeApi(state);
  fakeMachinesOf.get(api)?.setRightHandPlace(place);
  await renderApp(`/org/${ORG_ID}/agents/${LODI_ID}`, { api });
  await settle(8);
  return state;
}

test("the row picks the workspace's computer or one of yours, each saying who else uses it", async () => {
  const state = await open({
    current: { machineId: WORKSPACE.machineId, own: false },
    workspace: WORKSPACE,
    computers: [MAC, OFFICE],
  });
  const row = computerRow();
  const trigger = within(row).getByRole("combobox", { name: "Onde o Lodi trabalha" });
  expect(trigger.textContent).toContain("Computador do workspace");
  trigger.focus();
  await act(async () => fireEvent.keyDown(trigger, { key: "Enter" }));
  expect(screen().getByRole("option", { name: /^PC do escritório/ }).textContent).toContain(
    "Offline agora · aberto a todos aqui, cujos agentes leem a pasta do Lodi",
  );
  expect(screen().getByRole("option", { name: /^MacBook da Ana/ }).textContent).toContain("Online · só você usa");
  await act(async () => fireEvent.click(screen().getByRole("option", { name: /^MacBook da Ana/ })));
  await settle(6);
  expect(state.calls.find((c) => c.method === "machines.setRightHandPlace")?.args).toEqual([ORG_ID, MAC.machineId]);
  expect(screen().getByText("O Lodi agora trabalha no MacBook da Ana na conversa de vocês.")).toBeTruthy();
  expect(computerRow().textContent).toContain("A pasta e o navegador dele no MacBook da Ana, como o seu usuário.");
  expect(within(computerRow()).getByRole("button", { name: "Abrir" })).toBeTruthy();
});

test("its computer offline: the cause, and the workspace's computer as the one way out", async () => {
  const state = await open({
    current: { machineId: MAC.machineId, own: true },
    workspace: WORKSPACE,
    computers: [{ ...MAC, online: false }],
  });
  expect(computerRow().textContent).toContain(
    "O MacBook da Ana está offline, então o Lodi não consegue usá-lo até ele voltar.",
  );
  await act(async () =>
    fireEvent.click(within(computerRow()).getByRole("button", { name: "Usar o computador do workspace" })),
  );
  await settle(6);
  expect(state.calls.find((c) => c.method === "machines.setRightHandPlace")?.args).toEqual([ORG_ID, null]);
  expect(screen().getByText("O Lodi agora trabalha no computador do workspace.")).toBeTruthy();
});

test("back on the workspace's computer, the row says why; with nothing of yours to pick, no picker", async () => {
  await open({
    current: { machineId: WORKSPACE.machineId, own: false },
    fallback: { reason: "role", name: "MacBook da Ana" },
    workspace: WORKSPACE,
    canPick: false,
    computers: [MAC],
  });
  expect(computerRow().textContent).toContain(
    "Seu cargo não inclui mais o computador dos próprios agentes, então o Lodi deixou de usar o MacBook da Ana.",
  );
  expect(within(computerRow()).queryByRole("combobox")).toBeNull();
});
