import type { AiAccounts, AiComputer, ApiClient, MachineAccount } from "@agenteschat/client";
import { expect, userEvent, within } from "storybook/test";
import { type FakeState, fakeMachinesOf } from "../../test/fake-api";

export const MAC: AiComputer = {
  machineId: "machine_1",
  name: "MacBook",
  online: true,
  mine: true,
  canAdd: true,
  keys: true,
  brains: { claude_code: true, codex: true },
  shares: { claude_code: true, codex: true, key: true },
};

export const account = (id: string, over: Partial<MachineAccount> = {}): AiAccounts["accounts"][number] => ({
  id,
  kind: "claude_code",
  label: `Claude ${id}`,
  named: true,
  email: `${id}@example.com`,
  plan: "max",
  status: "active",
  ownerId: "u-walter",
  ownerName: "Walter",
  mine: true,
  usedBy: [],
  usage: null,
  provider: null,
  keyHint: null,
  machineId: MAC.machineId,
  computer: MAC.name,
  ...over,
});

const USAGE: NonNullable<MachineAccount["usage"]> = {
  windows: [
    { kind: "five_hour", usedPercent: 84, resetsAt: "2026-10-14T15:40:00.000Z" },
    { kind: "seven_day", usedPercent: 31, resetsAt: "2026-10-18T09:00:00.000Z" },
  ],
  source: "probe",
  at: "2026-10-14T13:40:00.000Z",
};

export const WORK = account("work", {
  label: "Work",
  email: "walter@example.com",
  plan: "team",
  usedBy: ["Ada"],
  usage: USAGE,
});
export const CHATGPT = account("chatgpt", {
  kind: "codex",
  label: "ChatGPT",
  email: "walter@example.com",
  plan: "pro",
  usedBy: ["Atlas"],
});
export const KEY = account("minimax", {
  label: "MiniMax",
  email: null,
  plan: null,
  provider: "minimax",
  keyHint: "MnOp",
});

/** Sets the accounts the fake computers report. */
export const withAccounts =
  (accounts: AiAccounts["accounts"], computers: AiComputer[] = [MAC]) =>
  (api: ApiClient) =>
    fakeMachinesOf.get(api)?.setAiAccounts({ accounts, computers });

/** Every agent is Walter's and thinks, so the accounts card shows its list and not the first-connect moment. */
export function thinking(state: FakeState): FakeState {
  for (const agent of state.agents) agent.ownerUserId = "u-walter";
  state.aiStatus = { any: true, agents: state.agents.map((a) => ({ agentId: a.id, state: "ready" as const })) };
  for (const key of state.credentials) key.label = "Acme's Claude key";
  return state;
}

/** No plan anywhere: not even the computer's own sign-in, which the usage view adds on its own. */
export function noPlans(api: ApiClient) {
  const usage = api.orgs.planUsage;
  api.orgs.planUsage = async (...args) => ({ ...(await usage(...args)), accounts: [] });
}

/** Opens what a button named `name` opens, and waits for the dialog. */
export async function openDialog(name: string | RegExp, within_: HTMLElement = document.body) {
  const page = within(within_);
  const [button] = await page.findAllByRole("button", { name }, { timeout: 5000 });
  await userEvent.click(button as HTMLElement);
  const dialogs = await within(document.body).findAllByRole("dialog", {}, { timeout: 5000 });
  const dialog = dialogs.at(-1) as HTMLElement;
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Walter's agents have no AI: what opens the team's Connect an AI. */
export function noAi(state: FakeState): FakeState {
  for (const agent of state.agents) agent.ownerUserId = "u-walter";
  state.aiStatus = {
    any: false,
    agents: state.agents.map((a) => ({ agentId: a.id, state: "no_ai" as const, reason: "no_key" as const })),
  };
  state.credentials = [];
  state.defaultCredentialId = null;
  return state;
}

/** A paired computer of Walter's with these accounts, so a sign-in has somewhere to happen. */
export const withComputer =
  (accounts: AiAccounts["accounts"] = [], computers: AiComputer[] = [MAC]) =>
  (api: ApiClient) => {
    const machines = fakeMachinesOf.get(api);
    machines?.pair({ id: MAC.machineId, name: MAC.name, agents: [] });
    machines?.setAiAccounts({ accounts, computers });
  };

/** Clicks a button of the open dialog by name and waits for the dialog to be there. */
export async function step(name: string | RegExp) {
  const dialogs = await within(document.body).findAllByRole("dialog", {}, { timeout: 5000 });
  const dialog = dialogs.at(-1) as HTMLElement;
  await userEvent.click(await within(dialog).findByRole("button", { name }, { timeout: 5000 }));
  return (await within(document.body).findAllByRole("dialog", {}, { timeout: 5000 })).at(-1) as HTMLElement;
}
