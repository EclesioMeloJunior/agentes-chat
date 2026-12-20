import type { ApiClient, PluginDetail, PluginInstall, PluginRecipe } from "@agenteschat/client";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ADA_ID, ORG_ID, screen } from "../app";
import { onPage } from "../plays";

const meta = {
  title: "Web/Settings/Plugins",
  parameters: {
    covers: {
      route: "/org/$orgId/settings/$section",
      files: ["components/AppStore.tsx", "components/plugins/PluginFlow.tsx", "components/plugins/plugin-store.tsx"],
    },
  },
} satisfies Meta;
export default meta;

/** The app store over Settings › Apps, on HeyGen's page. */
const HEYGEN = `/org/${ORG_ID}/settings/connectors?apps=store&app=plugin:heygen`;

/** HeyGen's recipe as `GET …/plugins/catalog` sends it (ADR 0280). */
const RECIPE: PluginRecipe = {
  id: "heygen",
  category: "marketing",
  brand: "heygen",
  brandColor: null,
  program: {
    name: "heygen",
    version: "0.13.0",
    source: "https://github.com/heygen-com/heygen-cli",
    license: "Apache-2.0",
  },
  steps: ["program", "device", "check"],
  fields: [],
  notice: null,
  keyOnServer: false,
};

/** HeyGen's page for its code and the code, as the server reads them from the program. */
const CODE: PluginDetail = { url: "https://app.heygen.com/oauth/device", code: "WXYZ-2345" };

/** Walter's install of HeyGen on Ada, waiting for the code to be typed on HeyGen's page. */
const waiting = (detail: PluginDetail = CODE): PluginInstall => ({
  id: "pi-heygen",
  plugin: "heygen",
  agentId: ADA_ID,
  status: "waiting",
  step: "device",
  account: null,
  error: null,
  version: null,
  machine: { id: "machine-mac", name: "mac-mini" },
  detail,
  installedByUserId: "u-walter",
  readyAt: null,
  checkedAt: null,
  createdAt: "2026-12-14T12:00:00.000Z",
  updatedAt: "2026-12-14T12:00:00.000Z",
});

/** The fake server's plugins: HeyGen in the catalog, and the installs given (each kept, for a play to move on). */
function withHeyGen(installs: PluginInstall[]) {
  return (api: ApiClient) => {
    const find = (id: string) => installs.find((p) => p.id === id) as PluginInstall;
    api.plugins = {
      catalog: async () => ({
        plugins: [RECIPE],
        xCallbackUrl: "https://chat.example.com/api/app/plugins/x-api/callback",
      }),
      list: async () => structuredClone(installs),
      get: async (_orgId, id) => structuredClone(find(id)),
      install: async () => structuredClone(waiting()),
      restart: async (_orgId, id) => structuredClone(find(id)),
      remove: async () => {},
      finishXSignIn: async () => {
        throw new Error("No sign-in waits here");
      },
    };
  };
}

/** HeyGen's page in the store: how it connects, what the agent may do and what asks. */
export const HeyGenPage: StoryObj = { ...screen(HEYGEN, { prepare: withHeyGen([]) }), tags: ["long-text"] };
HeyGenPage.name = "HeyGen's page";

/** The code to type on HeyGen's page: large, to copy, and HeyGen's page a press away. */
export const HeyGenCode: StoryObj = {
  ...screen(HEYGEN, {
    prepare: withHeyGen([waiting()]),
    play: async () => {
      await onPage(".plugin-device");
    },
  }),
  tags: ["long-text"],
};
HeyGenCode.name = "HeyGen: the code to type on its page";

/** The code ran out before it was typed: another on a press. */
export const HeyGenCodeExpired: StoryObj = screen(HEYGEN, {
  prepare: withHeyGen([waiting({ ...CODE, expired: true })]),
  play: async () => {
    await onPage(".ac-dialog__foot .ac-btn--primary");
  },
});
HeyGenCodeExpired.name = "HeyGen: the code ran out";

/** The install the Done story moves on, made anew each time the story starts. */
const signedIn = { installs: [] as PluginInstall[] };

/** Signed in: as whom, in one line. */
export const HeyGenDone: StoryObj = screen(HEYGEN, {
  prepare: (api) => {
    signedIn.installs = [waiting()];
    withHeyGen(signedIn.installs)(api);
  },
  play: async () => {
    await onPage(".plugin-device");
    // The server saw the account: the flow reads it again by itself.
    Object.assign(signedIn.installs[0] as PluginInstall, {
      status: "ready",
      step: null,
      account: "ada@example.com",
      version: "0.13.0",
      detail: {},
    });
    await onPage(".cflow__text:not(.muted)");
  },
});
HeyGenDone.name = "HeyGen connected";
