import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { screen } from "../app";
import { settingUp } from "./setup";

const meta = {
  title: "Web/Onboarding/Plan step",
  parameters: { covers: { route: "/onboarding", files: ["pages/onboarding/HireStep.tsx"] } },
} satisfies Meta;
export default meta;

const page = () => within(document.body);
/** A team on agentes.chat Cloud past its agent's step: the plan comes next. */
const atPlan = (personal = false) => settingUp({ area: "support", step: "agents", cloud: true, personal });

/** The first agent asleep among the places the next ones take, and the plan. */
export const Plan: StoryObj = screen("/onboarding", {
  state: () => atPlan(),
  play: async () => {
    await expect(await page().findByRole("button", { name: /^Subscribe/ }, { timeout: 5000 })).toBeVisible();
  },
});

export const PlanPersonal: StoryObj = screen("/onboarding", {
  state: () => atPlan(true),
  play: async () => {
    await expect(await page().findByRole("button", { name: /^Subscribe/ }, { timeout: 5000 })).toBeVisible();
  },
});

/** "Not now" asks first: without a plan the agent doesn't start. */
export const NotNow: StoryObj = screen("/onboarding", {
  state: () => atPlan(),
  play: async () => {
    await userEvent.click(await page().findByRole("button", { name: "Not now" }, { timeout: 5000 }));
    await page().findByRole("dialog", { name: "Continue without a plan?" }, { timeout: 5000 });
  },
});
