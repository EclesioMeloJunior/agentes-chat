import type { ApiClient } from "@agenteschat/client";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { fakeDevicesOf, fakeMachinesOf, NOW } from "../../test/fake-api";
import { acmeDevices, acmeState, MAC, ORG_ID } from "../../test/fixtures/devices";
import { dialogOpen } from "../plays";
import { filesScreen as screen } from "./page";

const meta = {
  title: "Web/Files/Machine access",
  parameters: {
    covers: {
      route: "/org/$orgId/settings/devices/$deviceId",
      files: ["components/Machines.tsx"],
    },
  },
} satisfies Meta;
export default meta;

const MAC_PAGE = `/org/${ORG_ID}/settings/devices/${MAC}`;
const SITE = "/Users/sam/Projects/acme-site";

/** The Devices fixture, with the MacBook as the machine it reports: two folders it lets agents into, its tools. */
const prepare = (api: ApiClient) => {
  fakeDevicesOf.get(api)?.set(acmeDevices(NOW));
  fakeMachinesOf.get(api)?.pair({
    id: MAC,
    name: "Sam's MacBook Pro",
    os: "darwin",
    access: {
      folders: [
        { path: SITE, agents: [] },
        { path: "/Users/sam/Documents/Invoices", agents: [] },
      ],
      tools: { claude: true, codex: true, commands: true, browser: false },
    },
  });
};

/** The folder's ⋯, brought into sight first: its card is below the window's fold, and the menu opens beside it. */
async function folderMenu() {
  const page = within(document.body);
  const more = await page.findByRole("button", { name: "acme-site actions" }, { timeout: 5000 });
  more.scrollIntoView({ block: "center" });
  await userEvent.click(more);
  await page.findByRole("menu", {}, { timeout: 5000 });
}

/** A folder's ⋯: take it away from every agent. */
export const FolderMenu: StoryObj = screen(MAC_PAGE, {
  state: () => acmeState(),
  prepare,
  play: async () => {
    await folderMenu();
  },
});

/** Taking a folder away: what the agents lose, asked before it goes. */
export const RemoveFolder: StoryObj = screen(MAC_PAGE, {
  state: () => acmeState(),
  prepare,
  play: async () => {
    await folderMenu();
    await userEvent.click(
      await within(document.body).findByRole("menuitem", { name: "Remove for everyone" }, { timeout: 5000 }),
    );
    await dialogOpen(/acme-site/);
  },
});
