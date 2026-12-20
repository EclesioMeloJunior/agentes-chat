import type { Meta, StoryObj } from "@storybook/react-vite";
import { within } from "storybook/test";
import { STORAGE_KEYS } from "@/lib/storage";
import { GENERAL_ID, ORG_ID, screen } from "../app";

const meta = {
  title: "Web/Shell/Paid moment",
  parameters: {
    covers: { route: "/org/$orgId/c/$channelId", files: ["components/arrival/PaidMoment.tsx"] },
  },
} satisfies Meta;
export default meta;

const CHANNEL = `/org/${ORG_ID}/c/${GENERAL_ID}`;

/** Back from a paid Checkout on the page it returned to: the moment in full. */
export const AfterPaying: StoryObj = screen(`${CHANNEL}?paid=1`, {
  play: async () => {
    await within(document.body).findByRole("dialog", { name: "Your plan is on" }, { timeout: 5000 });
  },
});

/** The plan turned on after the person went to another page: a card in the corner instead. */
export const AfterPayingCard: StoryObj = screen(CHANNEL, {
  prepare: () => sessionStorage.setItem(`${STORAGE_KEYS.paidMoment}.${ORG_ID}`, "{}"),
  play: async () => {
    await within(document.body).findByRole("region", { name: "Your plan is on" }, { timeout: 5000 });
  },
});
