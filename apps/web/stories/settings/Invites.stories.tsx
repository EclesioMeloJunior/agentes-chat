import type { InvitationWithStatus, InviteLink, JoinRequest } from "@agenteschat/client";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ADMIN_ROLE_ID, type FakeState } from "../../test/fake-api";
import { ADA_ID, ENG_ID, NOW, ORG_ID } from "../app";
import { dialogOpen, openMenu, openMenuInView, press } from "../plays";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Invites",
  parameters: {
    covers: {
      route: "/org/$orgId/settings/$section",
      files: [
        "components/invite/EditDialogs.tsx",
        "components/invite/InviteFields.tsx",
        "components/roles/RolesPicker.tsx",
      ],
    },
  },
} satisfies Meta;
export default meta;

const invites = `/org/${ORG_ID}/settings/invites`;
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();

const link = (over: Partial<InviteLink> & Pick<InviteLink, "id">): InviteLink => ({
  url: `https://agentes.example.com/invite/${over.id}`,
  expiresAt: days(6),
  createdAt: days(-1),
  createdBy: "Walter",
  createdByUserId: "u-walter",
  waiting: 0,
  plain: true,
  roleIds: [],
  channelIds: [],
  agentIds: [],
  maxUses: null,
  uses: 0,
  ...over,
});

const invitation = (
  over: Partial<InvitationWithStatus> & Pick<InvitationWithStatus, "id" | "email">,
): InvitationWithStatus => ({
  role: "member",
  roleIds: [],
  status: "pending",
  expiresAt: days(5),
  createdAt: days(-2),
  invitedBy: "Walter",
  url: `https://agentes.example.com/invite/tok-${over.id}`,
  ...over,
});

/** Acme's links (its own, and one that gives Admin and #eng to one person), an invitation and a request to join. */
function withInvites(s: FakeState): FakeState {
  s.inviteLinks = [
    link({ id: "link-plain", uses: 4 }),
    link({ id: "link-admin", plain: false, roleIds: [ADMIN_ROLE_ID], channelIds: [ENG_ID], maxUses: 1 }),
  ];
  s.invitations.push(invitation({ id: "inv-maria", email: "maria@example.com", channelIds: [ENG_ID] }));
  s.joinRequests = [
    {
      id: "r1",
      name: "Ana Souza",
      email: "ana@example.com",
      note: "The new designer on the site team",
      verified: true,
      createdAt: days(-0.1),
      expiresAt: days(12),
    },
  ];
  return s;
}

const withLinks = (play?: StoryObj["play"]) => settingsScreen(invites, { state: withInvites, play });

/** Settings › Invites, as the workspace's owner sees it. */
export const Invites: StoryObj = { ...settingsScreen(invites), tags: ["long-text"] };

const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000).toISOString();

const REQUEST: JoinRequest = {
  id: "req-1",
  name: "Sam Lee",
  email: "sam@example.com",
  note: "Hi! I joined the support team this week.",
  verified: true,
  link: { id: "link-1", createdBy: "Walter", roleIds: [], channelIds: [ENG_ID], agentIds: [ADA_ID], full: false },
  createdAt: at(-3),
  expiresAt: at(12 * 24),
};

const LINK: InviteLink = {
  id: "link-1",
  url: "http://localhost:3000/invite/link-1",
  expiresAt: at(5 * 24),
  createdAt: at(-48),
  createdBy: "Walter",
  createdByUserId: "u-walter",
  waiting: 1,
  plain: false,
  roleIds: [],
  channelIds: [ENG_ID],
  agentIds: [ADA_ID],
  maxUses: 10,
  uses: 3,
};

const INVITATION: InvitationWithStatus = {
  id: "inv-1",
  email: "kim@example.com",
  role: "member",
  roleIds: [],
  channelIds: [ENG_ID],
  agentIds: [ADA_ID],
  status: "pending",
  expiresAt: at(6 * 24),
  createdAt: at(-24),
  invitedBy: "Walter",
  url: "http://localhost:3000/invite/tok-inv-1",
};

/** A request waiting, a link with what it gives, and an invitation sent by email. */
const filled = (s: FakeState) => {
  s.joinRequests = [REQUEST];
  s.inviteLinks = [LINK];
  s.invitations.push(INVITATION);
  return s;
};

const opens = {
  layout: "fullscreen",
  covers: { route: "/org/$orgId/settings/$section", files: ["pages/InvitesPage.tsx"] },
};

/** Everything at once: who waits for an answer, the links, the invitations sent. */
export const Filled: StoryObj = settingsScreen(invites, { state: filled });

/** The ⋯ beside Invite people: the workspace's invitation link to copy. */
export const LinkToCopy: StoryObj = {
  ...settingsScreen(invites, {
    play: async () => {
      await openMenu("More options");
      await expect(
        await within(document.body).findByRole("menuitem", { name: "Copy invitation link" }, { timeout: 5000 }),
      ).toBeVisible();
    },
  }),
  parameters: opens,
};

/** A link's ⋯: edit what it gives, turn it off. */
export const LinkMenu: StoryObj = {
  ...settingsScreen(invites, {
    state: filled,
    play: () => openMenuInView("More actions for the Member link").then(() => undefined),
  }),
  parameters: opens,
};

/** Turning a link off asks first, and says who still waits through it. */
export const TurnOffLink: StoryObj = {
  ...settingsScreen(invites, {
    state: filled,
    play: async () => {
      await openMenuInView("More actions for the Member link");
      await press("Turn off link", "menuitem");
      await dialogOpen("Turn off the link?");
    },
  }),
  parameters: opens,
};

/** An invitation's ⋯: edit it, cancel it; its link keeps working until then. */
export const InvitationMenu: StoryObj = {
  ...settingsScreen(invites, {
    state: filled,
    play: () => openMenuInView("More for kim@example.com").then(() => undefined),
  }),
  parameters: opens,
};

/** Edit a link: its address, role, channels, agents and limits. */
export const EditLink: StoryObj = withLinks(async () => {
  await openMenu("More actions for the Admin link");
  await press("Edit", "menuitem");
  await dialogOpen("Invitation link");
});

/** Edit an invitation: its role, channels and agents. */
export const EditInvitation: StoryObj = withLinks(async () => {
  await openMenu("More for maria@example.com");
  await press("Edit", "menuitem");
  await dialogOpen("Invitation for maria@example.com");
});

/** A link's role field, open: the roles it may give. */
export const LinkRoleMenu: StoryObj = withLinks(async () => {
  await openMenu("More actions for the Admin link");
  await press("Edit", "menuitem");
  const dialog = await dialogOpen("Invitation link");
  await userEvent.click(within(dialog).getByLabelText("Role"));
  await expect(await within(document.body).findByRole("menu", { name: "Role" }, { timeout: 5000 })).toBeVisible();
});

/** The roles a request to join comes in with, picked before letting the person in. */
export const RequestRoles: StoryObj = withLinks(async () => {
  await openMenu("Roles for Ana Souza");
});

/** A server that sends no email: approving hands over the link to send, its address over Copy on a phone. */
export const SendTheLink: StoryObj = settingsScreen(invites, {
  state: (s) => {
    withInvites(s).approval = { outcome: "invited", url: "https://chat.example.com/invite/tok-r1", emailed: false };
    return s;
  },
  play: async () => {
    await press("Approve");
    await dialogOpen("Send Ana Souza this link");
  },
});
