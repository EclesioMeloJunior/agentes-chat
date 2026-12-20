import type { ApiClient } from "@agenteschat/client";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { fakeMailOf } from "../../test/fake-api";
import { MAIL_PROVIDERS } from "../../test/fakes/mail";
import { ORG_ID, screen } from "../app";
import { dialogOpen, press } from "../plays";

const meta = {
  title: "Web/AI accounts/Mail connect",
  parameters: {
    covers: { route: "/org/$orgId/settings/$section", files: ["components/MailConnect.tsx"] },
  },
} satisfies Meta;
export default meta;

/** The app store over Settings › Apps (ADR 0016, addendum of 2026-12-13), at a service's page with `app`. */
const STORE = `/org/${ORG_ID}/settings/connectors?apps=store`;

/** A server that connects mailboxes: Gmail and Outlook by their sign-in, iCloud and any other by app password. */
const mailOn = (api: ApiClient) => {
  const mail = fakeMailOf.get(api);
  if (mail) mail.providers = MAIL_PROVIDERS;
};

const connect = (name: string): StoryObj =>
  screen(`${STORE}&app=mail-${name.toLowerCase()}`, {
    prepare: mailOn,
    play: async () => {
      await dialogOpen();
      await press(`Connect ${name}`);
      await dialogOpen(new RegExp(`Connect ${name}`));
    },
  });

/** iCloud: the address and an app password, with where to make one. */
export const ICloud: StoryObj = connect("iCloud");

/** Gmail: signing in happens on Google's page. */
export const Gmail: StoryObj = connect("Gmail");
