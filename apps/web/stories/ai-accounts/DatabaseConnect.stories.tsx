import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID, screen } from "../app";
import { dialogOpen, press } from "../plays";

const meta = {
  title: "Web/AI accounts/Database connect",
  parameters: {
    covers: { route: "/org/$orgId/settings/$section", files: ["components/DatabaseConnect.tsx"] },
  },
} satisfies Meta;
export default meta;

/** The app store's Database, then Connect: the address of a read-only user, and how to make one. */
export const ConnectDatabase: StoryObj = screen(`/org/${ORG_ID}/settings/connectors?apps=store&app=database`, {
  play: async () => {
    await press("Connect Database");
    await dialogOpen(/Connect Database/);
  },
});
