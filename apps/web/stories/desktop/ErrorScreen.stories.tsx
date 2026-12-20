import type { Meta, StoryObj } from "@storybook/react-vite";
import { ORG_ID, screen } from "../app";

const meta = {
  title: "Desktop/Web app/Error screen",
  tags: ["fixed-size"],
  parameters: { covers: { route: "/org/$orgId", desktop: ["components/ErrorScreen.tsx#ErrorScreen"] } },
} satisfies Meta;
export default meta;

/** The root's screen in the app's window: no title bar, the page's top drags the window. */
export const NotFound: StoryObj = screen(`/org/${ORG_ID}/no-such-page`, { notice: true, desktop: {} });
NotFound.name = "Page not found in the app";

/** On Windows the window's buttons stay in their corner: they live in a root of their own, which no error takes away. */
export const NotFoundOnWindows: StoryObj = screen(`/org/${ORG_ID}/no-such-page`, {
  notice: true,
  desktop: { platform: "windows" },
});
NotFoundOnWindows.name = "Page not found in the app on Windows";
