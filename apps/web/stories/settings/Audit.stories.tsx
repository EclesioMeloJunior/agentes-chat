import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID } from "../app";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Audit",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/** Settings › Audit, as the workspace's owner sees it. */
export const Audit: StoryObj = { ...settingsScreen(`/org/${ORG_ID}/settings/audit`), tags: ["long-text"] };
