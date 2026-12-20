import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID } from "../app";
import { asMember, settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Devices",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/** Settings › Devices, as the workspace's owner sees it. */
export const Devices: StoryObj = { ...settingsScreen(`/org/${ORG_ID}/settings/devices`), tags: ["long-text"] };

/** The same section for a member with no extra permissions. */
export const Member: StoryObj = settingsScreen(`/org/${ORG_ID}/settings/devices`, { state: asMember });
