import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID } from "../app";
import { press } from "../plays";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Access",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/** Settings › Access, as the workspace's owner sees it. */
export const Access: StoryObj = { ...settingsScreen(`/org/${ORG_ID}/settings/access`), tags: ["long-text"] };

/** Its Built-in tab: every workspace's five areas, more levels than a phone's width, the agents' column kept whole. */
export const BuiltIn: StoryObj = settingsScreen(`/org/${ORG_ID}/settings/access`, {
  play: async () => {
    await press("Built-in", "radio");
  },
});
