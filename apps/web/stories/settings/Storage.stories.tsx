import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID } from "../app";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Storage",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/** Settings › Storage, as the workspace's owner sees it. */
export const Storage: StoryObj = { ...settingsScreen(`/org/${ORG_ID}/settings/storage`), tags: ["long-text"] };
