import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { screen } from "../app";
import { out } from "../onboarding/setup";

const meta = {
  title: "Web/Public/Terms and privacy",
  parameters: { layout: "fullscreen", covers: { route: "/terms" } },
} satisfies Meta;
export default meta;

/** A server of its own with no page for these and no address of one elsewhere. */
const selfHosted = { ...out(), instance: { cloud: false } };

/** agentes.chat Cloud's Terms of Use, read signed out. */
export const Terms: StoryObj = screen("/terms", { state: out() });

/** The language switch open: it changes this page only. */
export const LanguageSwitch: StoryObj = screen("/terms", {
  state: out(),
  play: async () => {
    await userEvent.click(await within(document.body).findByRole("combobox", { name: "Language" }, { timeout: 5000 }));
    await expect(await within(document.body).findByRole("listbox", {}, { timeout: 5000 })).toBeVisible();
  },
});

export const TermsSelfHosted: StoryObj = screen("/terms", { state: selfHosted });

export const Privacy: StoryObj = {
  ...screen("/privacy", { state: out() }),
  parameters: { covers: { route: "/privacy" } },
};

export const PrivacySelfHosted: StoryObj = {
  ...screen("/privacy", { state: selfHosted }),
  parameters: { covers: { route: "/privacy" } },
  tags: ["long-text"],
};
