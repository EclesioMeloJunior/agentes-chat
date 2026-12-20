import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID } from "../app";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Approvals",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/** Settings › Approvals, as the workspace's owner sees it. */
export const Approvals: StoryObj = { ...settingsScreen(`/org/${ORG_ID}/settings/approvals`), tags: ["long-text"] };
