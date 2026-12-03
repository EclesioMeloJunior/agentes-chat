import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { AgentOwnMcp, ComputerSetup, DesktopStatus, Machine } from "@agenteschat/client";
import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { ADA_ID, createFakeApi, fakeBrowserOf, fakeMachinesOf, meAsAdmin, ORG_ID, seedState } from "./fake-api";
import { renderApp, screen, settle } from "./render";

afterEach(() => {
  setSystemTime();
  cleanup();
});

/** Mid-day: an hour away is still today, and a time today shows without its date. */
const MIDDAY = new Date(2026, 9, 21, 12);

interface Options {
  setup?: Partial<ComputerSetup>;
  machine?: Partial<Machine> | null;
  desktop?: Partial<DesktopStatus>;
  role?: "owner" | "admin" | "member";
  standing?: "hold";
}

/** Ada's page for Walter (an owner unless `role` says), and the entry's row on it. */
async function entryOf(o: Options = {}) {
  const state = seedState();
  const org = state.me?.organizations[0];
  // An admin: a member with the "Admin" role (ADR 0085).
  if (o.role === "admin") meAsAdmin(state);
  else if (org && o.role) org.role = o.role;
  if (org && o.standing) org.standing = { state: o.standing, reason: null };
  const api = createFakeApi(state);
  const fake = fakeBrowserOf.get(api);
  const machines = fakeMachinesOf.get(api);
  if (!fake || !machines) throw new Error("no fakes");
  if (o.setup) machines.setSetup(o.setup);
  if (o.machine !== null) {
    const m = machines.pair({ name: "Mac mini", os: "darwin", ...o.machine });
    await api.sandbox.setTarget(ORG_ID, ADA_ID, m.id);
  }
  fake.desktops.set(ADA_ID, o.desktop ?? { available: true, reason: null, running: true });
  await renderApp(`/org/${ORG_ID}/agents/${ADA_ID}`, { api });
  await settle(10);
  return screen().queryByRole("region", { name: "Computador da Ada" });
}

const line = (row: HTMLElement | null) => row?.querySelector(".cmp-entry__line")?.textContent ?? null;

describe("the agent page's one entry: its status line", () => {
  test("Cloud, its computer on its way: the time left as every screen says it, or nothing said yet", async () => {
    const at = (secondsLeft: number | null, step: "installing" | "connecting" = "installing") => ({
      step,
      secondsLeft,
      expectedReadyAt: secondsLeft === null ? null : new Date(Date.now() + secondsLeft * 1000).toISOString(),
    });
    expect(line(await entryOf({ setup: at(330), machine: null }))).toBe("Sendo preparado · faltam uns 6 min");
    cleanup();
    expect(line(await entryOf({ setup: at(50), machine: null }))).toBe("Sendo preparado · falta menos de um minuto");
    cleanup();
    expect(line(await entryOf({ setup: at(10, "connecting"), machine: null }))).toBe("Sendo preparado · quase pronto…");
    cleanup();
    expect(line(await entryOf({ setup: at(-30), machine: null }))).toBe(
      "Sendo preparado · demorando um pouco mais que o previsto",
    );
    cleanup();
    expect(line(await entryOf({ setup: at(null), machine: null }))).toBe("Sendo preparado");
  });

  test("Cloud, waiting for a computer: owners are promised the email when the server sends it; nobody else is", async () => {
    const wait = { state: "waiting" as const, reason: "capacity" as const, notifyByEmail: true };
    expect(line(await entryOf({ setup: wait, machine: null }))).toBe(
      "Esperando um computador disponível. Avisamos por e-mail.",
    );
    cleanup();
    expect(line(await entryOf({ setup: wait, machine: null, role: "admin" }))).toBe(
      "Esperando um computador disponível",
    );
    cleanup();
    expect(line(await entryOf({ setup: { ...wait, notifyByEmail: false }, machine: null }))).toBe(
      "Esperando um computador disponível",
    );
    cleanup();
    expect(line(await entryOf({ setup: { state: "problem" }, machine: null }))).toBe(
      "Problema ao preparar · já estamos cuidando",
    );
  });

  test("a hold wins over the wait: paused for now, never a countdown", async () => {
    const row = await entryOf({
      setup: { secondsLeft: 330, expectedReadyAt: new Date(Date.now() + 330_000).toISOString() },
      machine: null,
      standing: "hold",
    });
    expect(line(row)).toBe("Em pausa por enquanto");
    // Its pause icon on the first line's capitals when the words wrap; a line with no icon is just its words.
    expect(row?.querySelector(".cmp-entry__line")?.className).toBe("cmp-entry__line ac-iconline");
    cleanup();
    expect(line(await entryOf({ desktop: { available: true, reason: null, held: true } }))).toBe(
      "Em pausa por enquanto",
    );
  });

  test("its computer not answering (Cloud) or offline since a time (self-host)", async () => {
    setSystemTime(MIDDAY);
    const down = { desktop: { available: false, reason: "offline" } };
    const cloud = await entryOf({
      ...down,
      setup: { state: "ready" },
      machine: { name: "Computador da Acme", kind: "managed", os: "other", online: false },
    });
    expect(line(cloud)).toBe("Sem resposta · já estamos cuidando");
    cleanup();
    const seen = new Date(Date.now() - 20 * 60_000);
    const selfhost = await entryOf({ ...down, machine: { online: false, lastSeenAt: seen.toISOString() } });
    expect(line(selfhost)).toMatch(/^Offline desde \d\d:\d\d$/);
  });

  test("self-host: paused on the computer itself, until when", async () => {
    setSystemTime(MIDDAY);
    const until = new Date(Date.now() + 3_600_000).toISOString();
    expect(line(await entryOf({ machine: { paused: { until } } }))).toMatch(/^Pausado no Mac mini até \d\d:\d\d$/);
  });

  test("why nothing shows: uses neither, can't show; and no computer yet, with a picker", async () => {
    const neither = { desktop: { available: false, reason: "no_desktop" } };
    const screens = { available: true, reason: null };
    expect(line(await entryOf({ ...neither, machine: { os: "linux", desktopUse: screens } }))).toBe(
      "Não usa tela nem navegador",
    );
    cleanup();
    // A Mac or a PC has no screens for agents: only a browser it doesn't use.
    const none = { available: false, reason: "Agents use desktops only on Linux" };
    expect(line(await entryOf({ ...neither, machine: { desktopUse: none } }))).toBe("Não usa navegador");
    cleanup();
    const row = await entryOf({ machine: null, desktop: { available: false, reason: "no_computer" } });
    expect(line(row)).toBe("Sem computador ainda");
    expect(within(row as HTMLElement).getByRole("button", { name: "Escolher um computador" })).toBeTruthy();
    cleanup();
    const free = await entryOf();
    expect(line(free)).toBe("Disponível · ninguém usando agora");
    expect(free?.querySelector(".cmp-entry__line")?.className).toBe("cmp-entry__line");
  });
});

describe("what the agent keeps running (keep_running), under its computer", () => {
  const HOLD = {
    id: "0193f6b4-1111-7000-8000-000000000001",
    agentId: ADA_ID,
    machineId: "m1",
    what: "Bot do Telegram do suporte",
    why: "responde os clientes em um minuto",
    kind: "program" as const,
    since: "2026-10-21T09:00:00.000Z",
    until: null,
  };

  async function pageWith(holds: { canStop: boolean; until?: string | null }) {
    setSystemTime(MIDDAY);
    const state = seedState();
    const api = createFakeApi(state);
    const fake = fakeBrowserOf.get(api);
    const machines = fakeMachinesOf.get(api);
    if (!fake || !machines) throw new Error("no fakes");
    const m = machines.pair({ name: "Mac mini", os: "linux" });
    await api.sandbox.setTarget(ORG_ID, ADA_ID, m.id);
    fake.desktops.set(ADA_ID, { available: true, reason: null, running: true });
    fake.holds.set(ADA_ID, { holds: [{ ...HOLD, until: holds.until ?? null }], canStop: holds.canStop });
    await renderApp(`/org/${ORG_ID}/agents/${ADA_ID}`, { api });
    await settle(10);
    return { fake, row: screen().queryByRole("region", { name: "Mantido rodando" }) };
  }

  test("one line per hold: what, which agent, since when, until when; never words about the computer sleeping", async () => {
    const { row } = await pageWith({ canStop: true });
    expect(row).toBeTruthy();
    const text = row?.textContent ?? "";
    expect(text).toContain("Bot do Telegram do suporte");
    expect(text).toMatch(/Ada · desde .+ · até parar/);
    expect(text).not.toMatch(/acordad|dorm|pausa/i);
  });

  test("Stop is in the hold's ⋯ for who may use the computer, and takes it off", async () => {
    const { fake, row } = await pageWith({ canStop: true, until: "2026-10-24T18:00:00.000Z" });
    expect(row?.textContent).toMatch(/até .+18:00/);
    const more = within(row as HTMLElement).getByRole("button", { name: "Ações de “Bot do Telegram do suporte”" });
    // Radix menus open on pointer down.
    await act(async () => fireEvent.pointerDown(more, { button: 0, ctrlKey: false }));
    await settle(2);
    await act(async () => fireEvent.click(screen().getByRole("menuitem", { name: "Parar" })));
    await settle(10);
    expect(fake.holds.get(ADA_ID)?.holds).toEqual([]);
    expect(screen().queryByRole("region", { name: "Mantido rodando" })).toBeNull();
  });

  test("the worst case: ten holds, an unbroken name as long as it may be, each line whole with its ⋯", async () => {
    setSystemTime(MIDDAY);
    const state = seedState();
    const api = createFakeApi(state);
    const fake = fakeBrowserOf.get(api);
    const machines = fakeMachinesOf.get(api);
    if (!fake || !machines) throw new Error("no fakes");
    const m = machines.pair({ name: "Mac mini", os: "linux" });
    await api.sandbox.setTarget(ORG_ID, ADA_ID, m.id);
    fake.desktops.set(ADA_ID, { available: true, reason: null, running: true });
    const holds = Array.from({ length: 10 }, (_, i) => ({
      ...HOLD,
      id: `0193f6b4-1111-7000-8000-00000000001${i}`,
      what: i === 0 ? "W".repeat(80) : `Servidor de webhooks número ${i} que responde aos pedidos dos clientes`,
      until: i % 2 ? "2026-10-27T18:00:00.000Z" : null,
    }));
    fake.holds.set(ADA_ID, { holds, canStop: true });
    await renderApp(`/org/${ORG_ID}/agents/${ADA_ID}`, { api });
    await settle(10);
    const row = screen().getByRole("region", { name: "Mantido rodando" });
    expect(row.querySelectorAll(".cmp-kept__item")).toHaveLength(10);
    expect(within(row).getAllByRole("button")).toHaveLength(10);
  });

  test("who may only watch sees the lines, with no Stop", async () => {
    const { row } = await pageWith({ canStop: false });
    expect(row).toBeTruthy();
    expect(within(row as HTMLElement).queryByRole("button")).toBeNull();
  });
});

describe("Use your MCP servers, in its settings' computer section", () => {
  const TITLE = "Usar seus servidores MCP";

  async function settingsWith(machine: Partial<Machine>, tweak?: (api: ReturnType<typeof createFakeApi>) => void) {
    const api = createFakeApi(seedState());
    const m = fakeMachinesOf.get(api)?.pair({ name: "Mac mini", os: "darwin", ...machine }) as Machine;
    await api.sandbox.setTarget(ORG_ID, ADA_ID, m.id);
    tweak?.(api);
    await renderApp(`/org/${ORG_ID}/agents/${ADA_ID}?tab=settings&sec=computer`, { api });
    await settle(8);
    return { api, toggle: screen().queryByRole("switch", { name: TITLE }) };
  }

  test("whoever connected the computer turns it on; the ⓘ says what it lets through", async () => {
    const { api, toggle } = await settingsWith({});
    expect(toggle?.getAttribute("aria-checked")).toBe("false");
    await act(async () => fireEvent.click(toggle as HTMLElement));
    await settle(4);
    expect(screen().getByRole("switch", { name: TITLE }).getAttribute("aria-checked")).toBe("true");
    expect((await api.sandbox.computer(ORG_ID, ADA_ID)).ownMcp).toEqual({ on: true, blocked: null });
    const about = screen().getByRole("button", { name: `Sobre ${TITLE}` });
    await act(async () => fireEvent.click(about));
    await settle(2);
    expect(document.body.textContent).toContain("o que elas permitem roda sem pedir no chat");
  });

  test("another person's computer: no switch", async () => {
    const { toggle } = await settingsWith({ pairedBy: { id: "u-bia", name: "Bia" } });
    expect(toggle).toBeNull();
  });

  test("a saved sign-in: off, can't be turned on, and the line says why and the way out", async () => {
    const { toggle } = await settingsWith({}, (api) => {
      const computer = api.sandbox.computer;
      api.sandbox.computer = async (orgId, agentId) => ({
        ...(await computer(orgId, agentId)),
        ownMcp: { on: false, blocked: "sign_in" },
      });
    });
    expect(toggle?.getAttribute("aria-checked")).toBe("false");
    expect(toggle?.hasAttribute("disabled")).toBe(true);
    expect(document.body.textContent).toContain(
      "Com uma conta salva, atualize antes o programa do agentes.chat em Mac mini.",
    );
  });

  test("a computer that reports its servers: one switch each, keys for a program, whose plan it thinks with", async () => {
    let saved: unknown = null;
    await settingsWith({}, (api) => {
      const ownMcp: AgentOwnMcp = {
        on: true,
        blocked: null,
        canAdd: true,
        vaultKeys: ["NOTES_TOKEN", "OTHER_TOKEN"],
        plan: { label: "Max", owner: "Bia" },
        servers: [
          { name: "notes", type: "stdio", needs: ["NOTES_TOKEN"], on: true, keys: ["NOTES_TOKEN"] },
          { name: "tracker", type: "http", on: false, keys: [] },
        ],
      };
      api.sandbox.computer = async () => ({
        target: { kind: "machine", machineId: "m1", name: "Mac mini", online: true },
        ownMcp,
      });
      api.sandbox.setOwnMcp = async (_orgId, _agentId, change) => {
        saved = change;
        return ownMcp;
      };
    });
    expect(screen().queryByRole("switch", { name: TITLE })).toBeNull();
    expect(screen().getByRole("switch", { name: "notes" }).getAttribute("aria-checked")).toBe("true");
    const tracker = screen().getByRole("switch", { name: "tracker" });
    expect(tracker.getAttribute("aria-checked")).toBe("false");
    expect(document.body.textContent).toContain("Programa no computador · Espera NOTES_TOKEN");
    expect(document.body.textContent).toContain("Pensa com Max, o plano de Bia");
    await act(async () => fireEvent.click(tracker));
    await settle(2);
    expect(saved).toEqual({ servers: [{ name: "notes", keys: ["NOTES_TOKEN"] }, { name: "tracker" }] });
    await act(async () => fireEvent.click(screen().getByRole("button", { name: "Remover NOTES_TOKEN" })));
    await settle(2);
    expect(saved).toEqual({ servers: [{ name: "notes" }] });
  });

  test("whoever connected it, with no Vault key shared with the agent: says so under a program", async () => {
    await settingsWith({}, (api) => {
      api.sandbox.computer = async () => ({
        target: { kind: "machine", machineId: "m1", name: "Mac mini", online: true },
        ownMcp: {
          on: true,
          blocked: null,
          canAdd: true,
          vaultKeys: [],
          plan: null,
          servers: [{ name: "notes", type: "stdio", on: true, keys: [] }],
        },
      });
    });
    expect(screen().queryByRole("combobox", { name: "Adicionar chave" })).toBeNull();
    expect(document.body.textContent).toContain("Nenhuma chave do Cofre compartilhada com");
  });

  test("someone who manages the agent but didn't connect the computer: can only turn servers off", async () => {
    await settingsWith({}, (api) => {
      api.sandbox.computer = async () => ({
        target: { kind: "machine", machineId: "m1", name: "Mac mini", online: true },
        ownMcp: {
          on: true,
          blocked: null,
          canAdd: false,
          vaultKeys: ["NOTES_TOKEN"],
          plan: null,
          servers: [
            { name: "notes", type: "stdio", on: true, keys: [] },
            { name: "tracker", type: "http", on: false, keys: [] },
          ],
        },
      });
    });
    expect(screen().getByRole("switch", { name: "notes" }).hasAttribute("disabled")).toBe(false);
    expect(screen().getByRole("switch", { name: "tracker" }).hasAttribute("disabled")).toBe(true);
    expect(screen().queryByRole("combobox", { name: "Adicionar chave" })).toBeNull();
    expect(document.body.textContent).toContain(
      "Só quem é dono de Mac mini liga um servidor ou uma chave. Você pode desligar.",
    );
  });
});
