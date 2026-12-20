import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID } from "../app";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Import",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/** Settings › Import, as the workspace's owner sees it. */
export const Import: StoryObj = { ...settingsScreen(`/org/${ORG_ID}/settings/import`), tags: ["long-text"] };
