import type { Meta } from "@storybook/react-vite";
import { email } from "./email";

const meta = {
  title: "Email/AI plans",
  tags: ["long-text"],
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export default meta;

export const PlanOpened = email("plan_opened");
export const AccountOpened = email("account_opened");
export const PlanWaiting = email("plan_waiting");
export const PlanWaitingPicked = email("plan_waiting-picked");
export const PlanWaitingPickedSecondReminder = email("plan_waiting-later");
