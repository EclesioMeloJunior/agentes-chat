import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID } from "../app";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Billing",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/** Settings › Billing, on a server that runs a billing service. */
export const Billing: StoryObj = settingsScreen(`/org/${ORG_ID}/settings/billing`, {
  state: { authConfig: { billingUrl: "https://billing.example.com", cloud: true } },
});
