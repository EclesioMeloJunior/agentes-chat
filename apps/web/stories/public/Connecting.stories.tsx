import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen } from "../app";
import { out } from "../onboarding/setup";

const meta = {
  title: "Web/Public/Connecting an AI account",
  parameters: { covers: { route: "/conectando" } },
} satisfies Meta;
export default meta;

/** The sign-in's tab while the computer looks up Claude's page. */
export const Claude: StoryObj = screen("/conectando?kind=claude_code");

/** The same for ChatGPT, in a browser with nobody signed in: the page reads nothing. */
export const ChatGptSignedOut: StoryObj = screen("/conectando?kind=codex", { state: out() });

/** No account named in the link. */
export const AnyAccount: StoryObj = { ...screen("/conectando"), tags: ["long-text"] };
