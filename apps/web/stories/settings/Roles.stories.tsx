import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { ORG_ID } from "../app";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Roles",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/** Settings › Roles, as the workspace's owner sees it. */
export const Roles: StoryObj = { ...settingsScreen(`/org/${ORG_ID}/settings/roles`), tags: ["long-text"] };

/** Create role, opened by the page's own search parameter. */
export const CreateRole: StoryObj = settingsScreen(`/org/${ORG_ID}/settings/roles?create=1`, {
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog", {}, { timeout: 5000 });
    await expect(dialog).toHaveAccessibleName("Create role");
  },
});
