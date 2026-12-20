import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID } from "../app";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/About",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/** Settings › About, as the workspace's owner sees it. */
export const About: StoryObj = { ...settingsScreen(`/org/${ORG_ID}/settings/about`), tags: ["long-text"] };
