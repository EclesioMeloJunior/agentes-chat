import "../../../apps/web/src/styles.css";
import type { Decorator, Preview } from "@storybook/react-vite";
import { forgetStorage } from "../../../apps/web/stories/fresh";
import { LOCALE_CODES } from "../../../packages/i18n/src/locale";
import { switchTheme } from "../../../packages/ui/src/theme";

// Here, before any story's file loads: some of the app's modules read what the browser kept as they load (whether the
// sidebar is folded), and the capture opens each story in a browser the stories before it wrote to. A story's own
// loader would come too late.
forgetStorage();

// The pseudo-states addon rewrites every stylesheet of the page after each render. It is loaded only for a story that
// sets `parameters.pseudo`, so every other picture (each one is its own page load) is taken exactly as without it.
let pseudoState: Decorator | undefined;

const preview: Preview = {
  parameters: { layout: "padded" },
  globalTypes: {
    theme: {
      description: "Theme",
      toolbar: { title: "Theme", icon: "mirror", items: ["light", "dark"], dynamicTitle: true },
    },
    // Read by the web app's screens (apps/web/stories/app.tsx); the capture sets it for a `long-text` story.
    locale: {
      description: "Language of the app's screens",
      toolbar: { title: "Language", icon: "globe", items: LOCALE_CODES, dynamicTitle: true },
    },
  },
  // `pseudo` is the addon's own global: Storybook drops an update to a global it was not given.
  initialGlobals: { theme: "light", locale: "en", pseudo: false },
  loaders: [
    async ({ parameters }) => {
      if (parameters.pseudo && !pseudoState) {
        pseudoState = (await import("storybook-addon-pseudo-states/preview")).decorators[0] as Decorator;
      }
    },
  ],
  decorators: [
    (Story, context) => (context.parameters.pseudo && pseudoState ? pseudoState(Story, context) : <Story />),
    (Story, { globals }) => {
      switchTheme(globals.theme === "dark" ? "dark" : "light");
      return <Story />;
    },
  ],
};

export default preview;
