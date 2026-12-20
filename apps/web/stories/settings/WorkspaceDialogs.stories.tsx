import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import type { FakeState } from "../../test/fake-api";
import { ORG_ID } from "../app";
import { dialogOpen, press } from "../plays";
import { settingsScreen } from "./page";

const meta = {
  title: "Web/Settings/Workspace dialogs",
  parameters: {
    covers: {
      route: "/org/$orgId/settings/$section",
      files: [
        "components/WorkspaceAccent.tsx",
        "components/WorkspaceModeDialog.tsx",
        "components/ProfilePhoto.tsx",
        "components/ReportProblem.tsx",
      ],
    },
  },
} satisfies Meta;
export default meta;

const GENERAL = `/org/${ORG_ID}/settings/general`;

const personal = (s: FakeState) => {
  const org = s.me?.organizations[0];
  if (org) org.mode = "personal";
  return s;
};

const selfHosted = (s: FakeState) => {
  s.edition = "selfhost";
  return s;
};

/** Accent color: the suggestions, the picker and a mention and a link in the color picked. */
export const AccentPicker: StoryObj = settingsScreen(GENERAL, {
  play: async () => {
    await press("Change color");
    await dialogOpen("Accent color");
  },
});

/** Switching a team's workspace to personal: what changes for everyone. */
export const SwitchToPersonal: StoryObj = settingsScreen(GENERAL, {
  play: async () => {
    await press("Switch to personal");
    await dialogOpen("Switch to a personal workspace");
  },
});

/** Switching a personal workspace to a team's: it asks the team's name. */
export const SwitchToTeam: StoryObj = settingsScreen(GENERAL, {
  state: personal,
  play: async () => {
    await press("Switch to team");
    await dialogOpen("Switch to a team workspace");
  },
});

/** Workspace logo, before a picture is chosen. */
export const LogoDialog: StoryObj = settingsScreen(GENERAL, {
  play: async () => {
    await press("Upload logo");
    await dialogOpen("Workspace logo");
  },
});

/** Send a report, on a self-hosted server: everything that is sent, shown before it goes. */
export const ReportProblem: StoryObj = settingsScreen(GENERAL, {
  state: selfHosted,
  play: async () => {
    await press("Send a report");
    await dialogOpen("Send a report to agentes.chat");
  },
});

/** The report sent: its code, to quote when writing to the team. */
export const ReportSent: StoryObj = settingsScreen(GENERAL, {
  state: selfHosted,
  play: async () => {
    await press("Send a report");
    const dialog = within(await dialogOpen("Send a report to agentes.chat"));
    const send = await dialog.findByRole("button", { name: "Send" }, { timeout: 5000 });
    await waitFor(() => expect(send).toBeEnabled(), { timeout: 5000 });
    await userEvent.click(send);
    await expect(await within(document.body).findByText("Report R-7K3QXM sent", {}, { timeout: 5000 })).toBeVisible();
  },
});
