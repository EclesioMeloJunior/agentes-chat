import type { Meta, StoryObj } from "@storybook/react-vite";
import { within } from "storybook/test";
import { ORG_ID } from "../app";
import { dialogOpen, openMenuInView, press } from "../plays";
import { asMember, settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Members",
  parameters: { covers: { route: "/org/$orgId/settings/$section" } },
} satisfies Meta;
export default meta;

/** Settings › Members, as the workspace's owner sees it. */
export const Members: StoryObj = { ...settingsScreen(`/org/${ORG_ID}/settings/members`), tags: ["long-text"] };

/** The same section for a member with no extra permissions. */
export const Member: StoryObj = settingsScreen(`/org/${ORG_ID}/settings/members`, { state: asMember });

/** The old Members address opens the section in the settings. */
export const FromOldMembersAddress: StoryObj = {
  ...settingsScreen(`/org/${ORG_ID}/members`),
  parameters: { layout: "fullscreen", covers: { route: "/org/$orgId/members" } },
};

const people = {
  layout: "fullscreen",
  covers: { route: "/org/$orgId/settings/$section", files: ["pages/MembersPage.tsx"] },
};
const members = `/org/${ORG_ID}/settings/members`;

/** A person's ⋯: message them, their roles, remove them. */
export const PersonMenu: StoryObj = {
  ...settingsScreen(members, { play: () => openMenuInView("More for João").then(() => undefined) }),
  parameters: people,
};

/** The ⋯'s Roles: each tick gives or takes one at once. */
export const PersonRoles: StoryObj = {
  ...settingsScreen(members, {
    play: async () => {
      await openMenuInView("More for João");
      await press("Roles", "menuitem");
      await within(document.body).findAllByRole("menuitemcheckbox", {}, { timeout: 5000 });
    },
  }),
  parameters: people,
};

/** On a server that sends no email, the owner makes a new-password link for someone who forgot theirs. */
export const NewPasswordLink: StoryObj = {
  ...settingsScreen(members, {
    state: { authConfig: { passwordReset: false } },
    play: async () => {
      await openMenuInView("More for João");
      await press(/^Make a new-password link/, "menuitem");
      await dialogOpen("New-password link for João");
    },
  }),
  parameters: people,
};
