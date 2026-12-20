import type { Meta, StoryObj } from "@storybook/react-vite";
import { rememberPublicUrl } from "@/lib/public-origin";
import { ORG_ID } from "../app";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Integrations",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/**
 * Settings › Integrations, as the workspace's owner sees it. The page learns the server's public address as the app's
 * start does: the catalog is served on a random local port, which the addresses would show otherwise.
 */
export const Integrations: StoryObj = {
  ...settingsScreen(`/org/${ORG_ID}/settings/integrations`, {
    prepare: () => rememberPublicUrl("https://agentes.example.com"),
  }),
  tags: ["long-text"],
};
