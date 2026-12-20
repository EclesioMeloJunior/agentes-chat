import { ApiError } from "@agenteschat/client";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen } from "../app";
import { dialogOpen } from "../plays";

const meta = {
  title: "Web/Public/Addresses that move on",
  parameters: { layout: "fullscreen", covers: { route: "/" } },
} satisfies Meta;
export default meta;

/** The server's own address, signed in: on to the workspace opened last. */
export const Home: StoryObj = screen("/");

/** The desktop app's "Add a password" on an account that signs in another way: the dialog over the workspace. */
export const AddPasswordFromTheDesktopApp: StoryObj = {
  ...screen("/?open=password", {
    state: (s) => {
      if (s.me) s.me.user = { ...s.me.user, hasPassword: false };
      return s;
    },
    play: async () => {
      await dialogOpen("Add a password");
    },
  }),
  parameters: { covers: { route: "/", files: ["components/AddPassword.tsx"] } },
};

/** The referral link on a server with no referral service: the page that doesn't exist, with its way back. */
export const ReferWithNoService: StoryObj = {
  ...screen("/refer", {
    state: { referralsLinkError: new ApiError(404, "not_found", "No referral service") },
    notice: true,
  }),
  parameters: { covers: { route: "/refer" } },
};
