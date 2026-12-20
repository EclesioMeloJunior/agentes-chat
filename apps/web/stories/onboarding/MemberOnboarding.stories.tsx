import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ORG_ID, screen } from "../app";
import { joined, usageNoted, withoutAi } from "./setup";

const meta = {
  title: "Web/Onboarding/Member welcome",
  parameters: {
    covers: {
      route: "/welcome/$orgId",
      files: [
        "pages/MemberOnboardingPage.tsx",
        "pages/onboarding/AreaStep.tsx",
        "pages/onboarding/AgentStep.tsx",
        "pages/onboarding/AiStep.tsx",
        "pages/onboarding/UsageNote.tsx",
      ],
    },
  },
} satisfies Meta;
export default meta;

const path = `/welcome/${ORG_ID}`;
const page = () => within(document.body);
const click = async (name: string | RegExp) =>
  userEvent.click((await page().findAllByRole("button", { name }, { timeout: 5000 }))[0] as HTMLElement);

/** A member's step 1 of 2: the work of their own agent. */
export const WhatWillYourAgentDo: StoryObj = screen(path, { state: () => joined() });
export const PersonalWorkspace: StoryObj = screen(path, { state: () => joined({ personal: true }) });
/** Where the law asks first, the product analytics question in the work step's footer. */
export const UsageDataAsked: StoryObj = screen(path, { state: () => usageNoted(true, joined()) });

/** Step 2 of 2, after one tap on a work. */
export const MeetTheirAgent: StoryObj = screen(path, {
  state: () => joined(),
  play: async () => {
    await click(/^Marketing/);
    await expect(await page().findByRole("heading", { name: /Marketing|marketing/ }, { timeout: 5000 })).toBeVisible();
  },
});

/** Where the workspace has no AI for the agent. */
export const BringYourAi: StoryObj = screen(path, {
  state: () => withoutAi(joined()),
  play: async () => {
    await click(/^Marketing/);
    await click("Continue");
    await expect(await page().findByRole("heading", { name: /AI/ }, { timeout: 5000 })).toBeVisible();
  },
});

/** Without the permission to create agents: the hello says so and its button opens the workspace. */
export const CannotCreateAgents: StoryObj = screen(path, { state: () => joined({ makes: false }) });

export const AskYourAiDialog: StoryObj = screen(path, {
  state: () => joined(),
  play: async () => {
    await click(/^Ask your AI/);
    await expect(await page().findByRole("dialog", {}, { timeout: 5000 })).toBeVisible();
  },
});

/** The hello that names the workspace, with a name that does not fit a line. */
export const LongNames: StoryObj = {
  ...screen(path, {
    state: () =>
      joined({ makes: false, name: "Cooperative of Agricultural Producers of the Upper River Valley and Districts" }),
  }),
  tags: ["long-text"],
};
