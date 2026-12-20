import type { ApiClient } from "@agenteschat/client";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { fakeMachinesOf } from "../../test/fake-api";
import { screen } from "../app";
import { out } from "../onboarding/setup";

const meta = {
  title: "Web/Public/Download the desktop app",
  parameters: { layout: "fullscreen", covers: { route: "/download" } },
} satisfies Meta;
export default meta;

/** The newest build on the fake server, as `file`; `targets`: the builds that have it (every one when unset). */
const released =
  (file = "agentes_1.8.0_universal.dmg", targets?: string[]) =>
  (api: ApiClient) =>
    fakeMachinesOf.get(api)?.setRelease(
      {
        version: "1.8.0",
        url: `/api/desktop/download/1.8.0/${file}`,
        sha256: "0".repeat(64),
        publishedAt: "2026-11-01T12:00:00.000Z",
        size: 98_765_432,
      },
      targets,
    );

/** Opened from a link for the Mac (the system is named so the picture is the same on every computer). */
export const Mac: StoryObj = screen("/download?system=mac", { state: out(), prepare: released() });

/** Signed in, the system switched to Windows by hand. */
export const Windows: StoryObj = screen("/download?system=mac", {
  prepare: released("agentes_1.8.0_x64-setup.exe"),
  play: async () => {
    await userEvent.click(await within(document.body).findByRole("radio", { name: "Windows" }, { timeout: 5000 }));
  },
});

export const LinuxArm: StoryObj = screen("/download?system=linux&arch=arm64", {
  state: out(),
  prepare: released("agentes_1.8.0_arm64.deb"),
});

/** No build for this system yet. */
export const NoBuildYet: StoryObj = {
  ...screen("/download?system=linux", { state: out(), prepare: released(undefined, ["darwin"]) }),
  tags: ["long-text"],
};
