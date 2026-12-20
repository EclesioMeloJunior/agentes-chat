import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID, screen } from "../app";

const meta = {
  title: "Web/Shell/Error and not-found screens",
  parameters: {
    covers: { route: "/org/$orgId/home", files: ["components/ErrorScreen.tsx", "components/NotMember.tsx"] },
  },
} satisfies Meta;
export default meta;

/** An address the app does not know, inside a workspace. */
export const NotFound: StoryObj = screen(`/org/${ORG_ID}/no-such-page`, { notice: true });
NotFound.name = "Not found";

/** A workspace the person is not in. */
export const NotMember: StoryObj = {
  ...screen("/org/org-elsewhere/home"),
  tags: ["long-text", "narrow"],
};
NotMember.name = "Not a member";
