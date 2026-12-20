import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID } from "../app";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Account",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/** Settings › Account, as the workspace's owner sees it. */
export const Account: StoryObj = { ...settingsScreen(`/org/${ORG_ID}/settings/account`), tags: ["long-text"] };
