import { seededRandom } from "@agenteschat/ui";
import { SKY_FILL_MS } from "@agenteschat/ui/sky/engine";
import type { StoryContext, StoryObj } from "@storybook/react-vite";
import page from "../cover.html?raw";
import {
  freshStorage,
  holdStill,
  markDesktop,
  offline,
  pickedLocale,
  putAddress,
  putBack,
  quiet,
  type WindowOptions,
} from "./window";

/** The cover's page as the app loads it (`cover.html`): its script finds its parts there. */
const markup = /<main[\s\S]*<\/main>/.exec(page)?.[0] ?? "";

/** The cover's script runs once a page: a second cover story in the same page starts it again from a fresh one. */
let started = false;

/**
 * The main window's default height (main_window.rs). Its width is the picture's: a cover at the window's default 1240 in
 * a 1280 picture would show a strip of the catalog's page beside it.
 */
const MAIN_WINDOW = { width: "100%", height: 800 };

export type CoverOptions = WindowOptions & {
  /**
   * The network: no server answers (`down`, the default), every address answers 404 (`notFound`), or this computer is
   * offline (`none`). `answers` names what a path answers past that.
   */
  net?: "down" | "notFound" | "none";
  /** Runs once the cover's script started, before it says anything: a later clock, a showing called again. */
  start?: () => void;
  /** False: pictured while it loads, before it says anything. */
  waits?: boolean;
};

function prepare(address: string, options: CoverOptions, globals: StoryContext["globals"]) {
  putBack();
  markDesktop();
  freshStorage();
  pickedLocale(globals);
  offline(options.net === "notFound" ? "notFound" : "reject", options.answers);
  if (options.net === "none") Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
  // Its agent and sky are drawn from the same random numbers on every run.
  Math.random = seededRandom(address);
  // On a Mac unless the address names another system (the cover reads it from the browser's user agent).
  putAddress(address.includes("platform=") ? address : `${address}&platform=mac`);
  return {};
}

/** Until the cover shows more than its wordmark while the page loads (`data-showing`, `src/cover/stuck.ts`). */
async function spoken(timeoutMs = 15_000) {
  const said = () => document.querySelector(".cover")?.getAttribute("data-showing") !== "loading";
  const until = performance.now() + timeoutMs;
  while (!said() && performance.now() < until) await new Promise((ok) => requestAnimationFrame(ok));
}

/**
 * A story of the main window's cover (`cover.html`, `src/cover/main.ts`) at the main window's default size, its script
 * answered by the fake app (`src/dev/fake-cover.ts`, whose address picks the server and its state). `play` acts once
 * the cover said something.
 */
export function cover(address: string, options: CoverOptions = {}): StoryObj {
  return {
    parameters: { layout: "fullscreen", covers: options.covers },
    loaders: [async ({ globals }) => prepare(address, options, globals)],
    beforeEach: () => putBack,
    render: () => (
      <div
        data-whole-window=""
        // Layout containment: the cover's fixed parts fill this box, not the catalog's page.
        style={{ ...MAIN_WINDOW, contain: "layout" }}
        ref={(el) => {
          if (el && !el.firstChild) el.innerHTML = markup;
        }}
      />
    ),
    play: async (context) => {
      if (started) {
        location.reload();
        return new Promise(() => {});
      }
      started = true;
      await import("../src/dev/fake-cover");
      // Its agent, drawn once with reduced motion, takes its pose from its first frame's time: the same on every run.
      // Only that frame: the sky's frames need the real time.
      const real = window.requestAnimationFrame;
      window.requestAnimationFrame = (draw) => real.call(window, () => draw(1000));
      await import("../src/cover/main");
      window.requestAnimationFrame = real;
      options.start?.();
      // The last showing began by now: the script's start, or a showing `start` called again.
      const shown = performance.now();
      if (options.waits !== false) await spoken();
      await options.play?.(context);
      await quiet();
      // Its sky fills in its first seconds from when it showed: a cover that speaks sooner (a server too old answers at
      // once) waits until it is full. The clock is never stopped ahead of real time: the sky's frames run on real time
      // and would draw nothing until it caught up.
      while (performance.now() < shown + SKY_FILL_MS) await new Promise((ok) => requestAnimationFrame(ok));
      await holdStill(performance.now());
    },
  };
}
