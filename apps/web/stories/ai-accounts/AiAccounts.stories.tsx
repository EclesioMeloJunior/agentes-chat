import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import type { FakeState } from "../../test/fake-api";
import { ORG_ID, screen } from "../app";
import { openMenuInView, press } from "../plays";
import { account, CHATGPT, KEY, noPlans, openDialog, thinking, WORK, withAccounts } from "./shared";

const meta = {
  title: "Web/AI accounts/AI accounts",
  parameters: {
    covers: {
      route: "/org/$orgId/settings/$section",
      files: [
        "components/ai/AiHub.tsx",
        "components/ai/AiAccounts.tsx",
        "components/ai/AccountOrder.tsx",
        "components/ai/AddAccountFlow.tsx",
        "components/ai/AddAccountDialog.tsx",
        "components/PeopleUsage.tsx",
      ],
    },
  },
} satisfies Meta;
export default meta;

const PATH = `/org/${ORG_ID}/settings/usage?tab=accounts`;
const accounts = [WORK, CHATGPT, KEY];

const list = (over: Parameters<typeof screen>[1] = {}): StoryObj =>
  screen(PATH, { state: thinking, prepare: withAccounts(accounts), ...over });

/** The workspace's AI accounts as an owner sees them: plans with their usage meters, and an API key. */
export const Accounts: StoryObj = list();

const noKeys = (s: FakeState) => {
  s.credentials = [];
  s.defaultCredentialId = null;
  return s;
};

/** Nothing connected yet: the first-connect moment. */
export const Empty: StoryObj = screen(PATH, {
  state: noKeys,
  prepare: (api) => {
    withAccounts([])(api);
    noPlans(api);
  },
});

/** A member who is not an admin: their own accounts, never the workspace's keys. */
export const Member: StoryObj = screen(PATH, {
  state: (s) => {
    thinking(s);
    if (s.me?.organizations[0]) s.me.organizations[0].role = "member";
    return s;
  },
  prepare: withAccounts(accounts),
});

/** Another person's account that serves the whole workspace, beside the viewer's own. */
export const SomeoneElses: StoryObj = list({
  prepare: withAccounts([
    WORK,
    account("joao", {
      label: "João's Claude",
      email: null,
      mine: false,
      ownerId: "u-joao",
      ownerName: "João",
      usedBy: ["Atlas"],
    }),
  ]),
});

/** An account whose sign-in ended. */
export const SignedOut: StoryObj = list({
  prepare: withAccounts([
    { ...WORK, status: "signed_out", signedOut: { at: "2026-10-14T09:12:00.000Z", httpStatus: 401, said: null } },
    CHATGPT,
  ]),
});

/** Names and emails that do not fit a line, and a limit that is almost reached. */
export const LongNames: StoryObj = {
  ...list({
    prepare: withAccounts([
      account("long-1", {
        label: "Quarterly planning and finance review account for the whole operations department",
        email: "operations.finance.review.team-with-a-very-long-address@subsidiary.example.com",
        plan: "team",
        usedBy: ["Ada", "Atlas", "Lodi"],
        usage: {
          ...(WORK.usage as NonNullable<typeof WORK.usage>),
          windows: [{ kind: "five_hour", usedPercent: 99, resetsAt: "2026-10-14T14:00:00.000Z" }],
        },
      }),
      account("long-2", { label: "Unbreakable".repeat(10), email: null, provider: "zai", keyHint: "Ab12", plan: null }),
    ]),
  }),
  tags: ["long-text"],
};

/** Many accounts of one maker. */
export const ManyAccounts: StoryObj = list({
  prepare: withAccounts(
    Array.from({ length: 12 }, (_, n) =>
      account(`many-${n + 1}`, {
        label: `Claude ${n + 1}`,
        email: `walter${n + 1}@example.com`,
        usedBy: n < 3 ? ["Ada"] : [],
      }),
    ),
  ),
});

const openAccount = async () => {
  const page = within(document.body);
  const [row] = await page.findAllByText("Work", {}, { timeout: 5000 });
  await userEvent.click(row?.closest(".plan-row__head") ?? (row as HTMLElement));
  const dialogs = await page.findAllByRole("dialog", {}, { timeout: 5000 });
  return dialogs.at(-1) as HTMLElement;
};

/** An account's own dialog: owner, plan, usage windows, who thinks with it, who may use it. */
export const AccountDialog: StoryObj = list({
  play: async () => {
    const dialog = await openAccount();
    await expect(dialog).toBeVisible();
  },
});

/** The account dialog's menu: rename, sign in again, use on every agent, disconnect. */
export const AccountMenu: StoryObj = list({
  play: async () => {
    const dialog = await openAccount();
    const more = dialog.querySelector('button[aria-haspopup="menu"]') as HTMLElement;
    await userEvent.click(more);
    await within(document.body).findByRole("menu", {}, { timeout: 5000 });
  },
});

const fromMenu =
  (item: string | RegExp): StoryObj["play"] =>
  async () => {
    const dialog = await openAccount();
    await userEvent.click(dialog.querySelector('button[aria-haspopup="menu"]') as HTMLElement);
    const menu = await within(document.body).findByRole("menu", {}, { timeout: 5000 });
    await userEvent.click(within(menu).getByRole("menuitem", { name: item }));
    await within(document.body).findAllByRole("dialog", {}, { timeout: 5000 });
  };

/** Rename an account. */
export const Rename: StoryObj = list({ play: fromMenu("Rename") });

/** Disconnecting an account asks first and says which agents stop thinking with it. */
export const Disconnect: StoryObj = list({ play: fromMenu("Disconnect") });

/** Which account agents use first, and the switch to go on with the API key at a limit. */
export const OrderOfUse: StoryObj = list({
  play: async () => {
    const page = within(document.body);
    await userEvent.click(
      (await page.findAllByRole("button", { name: "More options" }, { timeout: 5000 }))[0] as HTMLElement,
    );
    const menu = await page.findByRole("menu", {}, { timeout: 5000 });
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Order of use" }));
    await page.findByRole("dialog", {}, { timeout: 5000 });
  },
});

/** The first step of Add account: one line per maker, and an API key. */
export const AddAccount: StoryObj = list({
  play: async () => {
    await openDialog("Add account");
  },
});

/**
 * Add account on a workspace with nothing connected, by an owner with no agent of their own (Ada and Atlas are
 * João's): it opens on the API key, which every agent without a plan thinks with, as `defaultChoice` decides.
 */
export const AddFirstAccount: StoryObj = screen(PATH, {
  state: noKeys,
  prepare: (api) => {
    withAccounts([])(api);
    noPlans(api);
  },
  play: async () => {
    await openDialog("Add account");
  },
});

/** Add account, then Claude: its sign-in step. */
export const AddClaude: StoryObj = list({
  play: async () => {
    const dialog = await openDialog("Add account");
    await userEvent.click(await within(dialog).findByRole("button", { name: /^Claude/ }, { timeout: 5000 }));
    await within(document.body).findAllByText(/^Sign in with Claude/, {}, { timeout: 5000 });
  },
});

/** Add account, then an API key. */
export const AddApiKey: StoryObj = list({
  play: async () => {
    const dialog = await openDialog("Add account");
    await userEvent.click(await within(dialog).findByRole("button", { name: /^API key/ }, { timeout: 5000 }));
    await within(document.body).findAllByText(/^Paste it here$/, {}, { timeout: 5000 });
  },
});

const openKeyMenu = () => openMenuInView("Actions for Acme's Claude key");

const keys = {
  layout: "fullscreen",
  covers: { route: "/org/$orgId/settings/$section", files: ["pages/SettingsPage.tsx"] },
};

/** An API key's ⋯: replace it, delete it. */
export const KeyMenu: StoryObj = {
  ...list({ play: () => openKeyMenu().then(() => undefined) }),
  parameters: keys,
};

/** Delete, from the key's ⋯: what stops working without it. */
export const KeyDelete: StoryObj = {
  ...list({
    play: async () => {
      await openKeyMenu();
      await press("Delete", "menuitem");
      await within(document.body).findByRole("dialog", { name: /^Delete/ }, { timeout: 5000 });
    },
  }),
  parameters: keys,
};
