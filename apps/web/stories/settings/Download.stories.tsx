import type { Meta, StoryObj } from "@storybook/react-vite";
import { fakeMachinesOf } from "../../test/fake-api";
import { ORG_ID } from "../app";
import { openMenu } from "../plays";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Download",
  parameters: { covers: { route: "/org/$orgId/settings/$section", files: ["components/devices/parts.tsx"] } },
} satisfies Meta;
export default meta;

/** Settings › Download, as the workspace's owner sees it. */
export const Download: StoryObj = { ...settingsScreen(`/org/${ORG_ID}/settings/download`), tags: ["long-text"] };

/** The desktop app for the other systems, in a menu, with a release for Mac, Windows and Linux. */
export const OtherSystems: StoryObj = settingsScreen(`/org/${ORG_ID}/settings/download`, {
  prepare: (api) =>
    fakeMachinesOf.get(api)?.setRelease(
      {
        version: "1.8.0",
        url: "/api/desktop/download/1.8.0/agentes.dmg",
        sha256: "0".repeat(64),
        publishedAt: "2026-10-01T12:00:00.000Z",
      },
      ["darwin", "windows", "linux"],
    ),
  play: async () => {
    await openMenu(/^(Other systems|Download the app)$/);
  },
});
