import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { screen } from "../app";
import { out } from "./setup";

const meta = {
  title: "Web/Onboarding/Reset password",
  parameters: {
    covers: { route: "/reset-password", files: ["pages/ResetPasswordPage.tsx", "components/AuthLayout.tsx"] },
  },
} satisfies Meta;
export default meta;

const page = () => within(document.body);
const state = out();

/** The link in the email: a field for the new password. */
export const NewPassword: StoryObj = screen("/reset-password?token=abc123", { state });

export const TooShort: StoryObj = screen("/reset-password?token=abc123", {
  state,
  play: async () => {
    await userEvent.type(await page().findByLabelText("Create a new password."), "abc");
  },
});

export const LongEnough: StoryObj = screen("/reset-password?token=abc123", {
  state,
  play: async () => {
    await userEvent.type(await page().findByLabelText("Create a new password."), "a-long-enough-password-1");
  },
});

export const Saved: StoryObj = screen("/reset-password?token=abc123", {
  state,
  play: async () => {
    await userEvent.type(await page().findByLabelText("Create a new password."), "a-long-enough-password-1");
    await userEvent.click(page().getByRole("button", { name: "Save password" }));
    await expect(await page().findByRole("heading", { name: "New password saved." }, { timeout: 5000 })).toBeVisible();
  },
});

/** No token in the address, or the server refused it. */
export const LinkExpired: StoryObj = screen("/reset-password", { state });
