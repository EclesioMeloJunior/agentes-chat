import { isAppLocale } from "@agenteschat/i18n/locale";
import { redrawSkies, seededRandom, trackInput } from "@agenteschat/ui";
import type { StoryContext, StoryObj } from "@storybook/react-vite";
import { I18nextProvider } from "react-i18next";
import "../src/styles.css";
import { within } from "storybook/test";
import { AppProvider } from "../src/app";
import { DesktopStore } from "../src/control/store";
import { fakeHostAt } from "../src/dev/address";
import { DevFrame } from "../src/dev/DevFrame";
import { writePref } from "../src/hooks";
import type { FakeHost } from "../src/host/fake";
import type { LayerRoute } from "../src/host/types";
import { desktopStrings, LOCALE_PREF, loadDesktopI18n, systemLocale } from "../src/i18n";
import { KitText } from "../src/ui/kit-words";
import { ToastProvider } from "../src/ui/Toast";
import "./story.css";

/** Storybook's own keys in the frame's address; every other one is the design address of the story before. */
const STORYBOOK_PARAMS = ["id", "viewMode", "globals", "args"];

/**
 * Puts `address` in the frame's own address: the fake host, the dev frame (`?paused=1`) and the first run (`?first=`)
 * read their options from it, as in `bun run dev`.
 */
export function putAddress(address: string) {
  const params = new URLSearchParams(location.search);
  for (const key of [...params.keys()]) if (!STORYBOOK_PARAMS.includes(key)) params.delete(key);
  for (const [key, value] of new URLSearchParams(address)) params.set(key, value);
  history.replaceState(history.state, "", `${location.pathname}?${params}`);
  return params;
}

/** The `route=` of a design address: the app layer's first route. */
export const routeAt = (route: LayerRoute) => `route=${encodeURIComponent(JSON.stringify(route))}`;

/** Each story starts like a freshly installed app: no preference of a story before. Storybook's own keys stay. */
export function freshStorage() {
  for (const area of [localStorage, sessionStorage])
    for (const key of Object.keys(area)) if (!/storybook/i.test(key)) area.removeItem(key);
}

/** The app's language from the catalog's toolbar, as if picked in its settings (the cover reads it there too). */
export function pickedLocale(globals: StoryContext["globals"]) {
  const locale = isAppLocale(globals.locale) ? globals.locale : "en";
  if (locale !== "en") writePref(LOCALE_PREF, locale);
  return locale;
}

/** The JSON a path answers past the catalog's own address, whatever the server (`/api/instance`, a release). */
export type Answers = Record<string, unknown>;

/** A newer version of the app than the fake host's 0.6.0, from the release the windows check (`/api/desktop/latest`). */
export const NEW_RELEASE = {
  version: "9.9.9",
  url: "https://app.agentes.chat/api/desktop/download/9.9.9/agentes_9.9.9_universal.dmg",
  notes: "- Agents pick up where they left off after a restart\n- Settings open faster",
};

/** A server's `GET /api/instance` answer, `over` what an agentes.chat this app speaks to says. */
export const instanceAt = (url: string, over: Answers = {}) => ({
  name: "agentes.chat",
  version: "1.4.0",
  api: 1,
  minApi: 1,
  url,
  ...over,
});

const pageFetch = window.fetch;
const realFetch = window.fetch.bind(window);
const pageRandom = Math.random;
/**
 * No network: anything past the catalog's own address answers as `answer` does, unless `answers` names its path. The
 * windows look for a new version of the app (no release: 404); the cover asks whether a server answers at all
 * (`reject`: it doesn't).
 */
export function offline(answer: "notFound" | "reject", answers: Answers = {}) {
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.origin === location.origin) return realFetch(input, init);
    if (url.pathname in answers) return Promise.resolve(Response.json(answers[url.pathname]));
    return answer === "reject"
      ? Promise.reject(new TypeError("Failed to fetch"))
      : Promise.resolve(new Response(null, { status: 404 }));
  }) as typeof fetch;
}

/**
 * What a desktop story changed on the page, put back: Storybook moves to the next story without loading the page again,
 * and a web story after it must find the real `fetch`, `Math.random`, `performance.now`, `navigator.onLine` and screen.
 */
export function putBack() {
  window.fetch = pageFetch;
  Math.random = pageRandom;
  delete (performance as { now?: unknown }).now;
  delete (navigator as { onLine?: unknown }).onLine;
  delete (screen as { availHeight?: unknown }).availHeight;
  delete document.documentElement.dataset.desktopStory;
  // How a story said the window is (title_bar.rs tells the app's pages on Windows).
  for (const name of ["data-maximized", "data-window-inactive", "data-system-bar", "data-snap"])
    document.documentElement.removeAttribute(name);
}

/**
 * A laptop's screen under the menu bar: the popover caps its height by the room the screen has, and the capture's
 * headless browser has an 800 × 600 screen, which would cut every popover with a menu open at 560.
 */
function laptopScreen() {
  Object.defineProperty(screen, "availHeight", { configurable: true, get: () => 900 });
}

/** Marks the page as a desktop window's (`story.css`). */
export const markDesktop = () => {
  document.documentElement.dataset.desktopStory = "";
};

/** The app's words in the language the catalog's toolbar picked. */
export const words = () => desktopStrings(systemLocale());

/** Presses the button named `name` (in the app's words, `words()`), once it shows. */
export const press = async (name: string) => (await within(document.body).findByRole("button", { name })).click();

/** Settings scrolled to the end of its section: what the 800-tall window shows below the fold. */
export function scrollToEnd() {
  const page = document.querySelector<HTMLElement>(".ac-dialog__page");
  page?.scrollTo({ top: page.scrollHeight });
}

const frame = () => new Promise((ok) => requestAnimationFrame(ok));
// Taken before any story holds it still.
const clock = performance.now.bind(performance);

/**
 * Waits until nothing on the page has changed for `quietMs` and the fonts are in: the fake host answers after a
 * pause (discovery, a server's check, a runner's start). A window that keeps ticking is pictured after `timeoutMs`.
 */
export async function quiet(quietMs = 600, timeoutMs = 12_000) {
  let last = clock();
  const watch = new MutationObserver(() => {
    last = clock();
  });
  watch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  const until = clock() + timeoutMs;
  try {
    while (clock() < until && (clock() - last < quietMs || document.fonts.status !== "loaded")) await frame();
  } finally {
    watch.disconnect();
  }
}

/**
 * Holds the page still for its picture, as the web app's stories do: animations finished, `performance.now` stopped at
 * one instant (`at`, one second in by default) and the skies drawn again at it.
 */
export async function holdStill(at = Math.min(clock(), 1000)) {
  const ending = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity);
  await Promise.all(ending.map((a) => a.finished.catch(() => undefined)));
  const still = at;
  performance.now = () => still;
  redrawSkies();
  await frame();
  await frame();
}

async function startWindow(address: string, globals: StoryContext["globals"], options: WindowOptions) {
  putBack();
  laptopScreen();
  markDesktop();
  // As the app's start does: a ring drawn on what a window focuses as it opens would be one no mouse or finger sees.
  trackInput();
  freshStorage();
  const locale = pickedLocale(globals);
  offline("notFound", options.answers);
  // Seeded for each story: a folder picked or a runner added draws from it.
  Math.random = seededRandom(address);
  const host = fakeHostAt(putAddress(`${address}&bare=1`));
  options.setup?.(host);
  const store = new DesktopStore(host, {});
  store.start();
  const i18n = await loadDesktopI18n(locale, host.platform);
  document.documentElement.lang = i18n.language;
  return { host, store, i18n };
}

type Window = Awaited<ReturnType<typeof startWindow>>;

/**
 * A story of one of the app's windows at its real size (the popover, the notch, the main window's app layer), drawn by
 * the app's own code on the fake host. `address` is the dev frame's (`window=app&scenario=here&phase=failing`, every
 * option in `src/host/fake.ts`, `src/dev/DevFrame.tsx` and `src/dev/first-run-start.ts`).
 */
export type WindowOptions = {
  /** Runs once the window has settled: a click to open something. */
  play?: StoryObj["play"];
  /** What the story shows of the app's windows and states, for the catalog's coverage (`scripts/catalog/coverage.ts`). */
  covers?: string[];
  /** What the network answers by path, past the catalog's own address (`offline`). */
  answers?: Answers;
  /** Shapes the fake host before the window draws: what its address has no word for (a runner's iPhone setup). */
  setup?: (host: FakeHost) => void;
};

export function desktopWindow(address: string, options: WindowOptions = {}): StoryObj {
  return {
    parameters: { layout: "fullscreen", covers: options.covers },
    loaders: [async ({ globals }) => ({ window: await startWindow(address, globals, options) })],
    beforeEach: () => putBack,
    render: (_args, { loaded }) => {
      const { host, store, i18n } = loaded.window as Window;
      return (
        <I18nextProvider i18n={i18n}>
          <KitText>
            <AppProvider host={host} store={store}>
              <ToastProvider>
                {/* The dev frame's page fills the catalog's window, as it fills the browser's. */}
                <div style={{ height: "100vh" }}>
                  <DevFrame host={host} />
                </div>
              </ToastProvider>
            </AppProvider>
          </KitText>
        </I18nextProvider>
      );
    },
    play: async (context) => {
      await quiet();
      await options.play?.(context);
      await quiet();
      await holdStill();
    },
  };
}
