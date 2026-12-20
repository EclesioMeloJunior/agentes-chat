import type { Meta, StoryObj } from "@storybook/react-vite";
import { withRightHand } from "../../test/fake-api";
import { ENG_ID, ORG_ID, screen } from "../app";
import { edited } from "./shell";

const meta = {
  title: "Web/Shell/Opening the workspace",
  parameters: { covers: { route: "/org/$orgId/" } },
} satisfies Meta;
export default meta;

// The workspace's bare address: where it lands is the picture.
const path = `/org/${ORG_ID}/`;

/** Nothing chosen: the home. */
export const OnTheHome: StoryObj = {
  ...screen(path),
  tags: ["long-text", "narrow"],
};

/** The person chose a channel to open on: #eng. */
export const OnAChannel: StoryObj = screen(path, {
  state: edited((s) => {
    const org = s.me?.organizations[0];
    if (org) org.start = { page: "channel", channelId: ENG_ID };
  }),
});

/** A workspace that is one person's own, nothing chosen: the conversation with its right hand. */
export const PersonalOnItsRightHand: StoryObj = screen(path, {
  state: edited((s) => {
    withRightHand(s);
    const org = s.me?.organizations[0];
    if (org) org.mode = "personal";
  }),
});
