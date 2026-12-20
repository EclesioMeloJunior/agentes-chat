import { holdSkies } from "@agenteschat/ui";
import type { i18n as I18n } from "i18next";
import { applyDesktopDevice, type ThisDeviceHealth, type ThisMacStatus } from "@/lib/desktop";
import type { DesktopServerWorkspaces } from "@/lib/workspaces";
import type { FakeState } from "../test/fake-api";

/**
 * The web app inside the desktop app's main window (`screen(path, { desktop })`): what the window tells the page, and
 * what the app answers it, as `apps/desktop/src-tauri/src/main_window.rs` does.
 */
export type DesktopApp = {
  /** The system the app runs on. Mac when not said. */
  platform?: "mac" | "windows" | "linux";
  /** "cpu": a window painted in software (Linux's WebKitGTK without its graphics card path). */
  renderer?: "gpu" | "cpu";
  /** The window in full screen (`fit_page`): no room kept for a Mac's window buttons, no window buttons on Windows. */
  fullscreen?: boolean;
  /** On Windows, the window maximized (`title_bar.rs`): its middle button restores it. */
  maximized?: boolean;
  /**
   * On Windows, the system's own title bar back over the page (`title_bar.rs`, a page shown before it said it draws the
   * window's buttons): the page draws none, and no bar of its own.
   */
  systemBar?: boolean;
  /**
   * `this_mac` `status`: which of this server's workspaces this computer works for. Not paired, agents allowed. With
   * `local` (the server the app runs on this computer) agents are never allowed here, and the fake server is a
   * self-hosted one, as that server is.
   */
  status?: Partial<ThisMacStatus>;
  /** `this_mac` `thisMacHealth`: nothing needs the person; a server here when `status.local`. */
  health?: ThisDeviceHealth;
  /** `this_mac` `workspaces`: the other servers' workspaces the app reads. None. */
  workspaces?: DesktopServerWorkspaces[];
};

type Window = typeof window & { __agentesDesktop?: unknown; __TAURI_INTERNALS__?: unknown };

/** What the app and `main.tsx` mark on `<html>`, taken away before each story. */
const WINDOW_MARKS = [
  "data-desktop",
  "data-desktop-renderer",
  "data-fullscreen",
  "data-window-buttons",
  "data-maximized",
  "data-window-inactive",
  "data-system-bar",
  "data-snap",
];

/** What each system's web view says it is: WKWebView, WebView2 and WebKitGTK, none of which the app changes. */
const WEB_VIEW = {
  mac: ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", "MacIntel"],
  windows: [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
    "Win32",
  ],
  linux: ["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)", "Linux x86_64"],
} as const;

/**
 * The page as the desktop app opens it, or as a browser does with no `app`: what `main_window.rs` sets before the page
 * starts (`initialization_script`) and tells it after (`fit_page`), what `main.tsx` does with it, and what the web view
 * says it is. Storybook keeps one page across stories: a `screen()` story without the app takes all of it away again,
 * a story of another kind opened after one with it does not.
 */
export function openInDesktopApp(app: DesktopApp | undefined, i18n: I18n, state: FakeState) {
  const w = window as Window;
  const root = document.documentElement;
  delete w.__agentesDesktop;
  delete w.__TAURI_INTERNALS__;
  for (const name of ["userAgent", "platform"] as const) delete (navigator as Partial<Navigator>)[name];
  for (const name of WINDOW_MARKS) root.removeAttribute(name);
  holdSkies(false);
  if (!app) return;
  const platform = app.platform ?? "mac";
  const renderer = app.renderer ?? (platform === "linux" ? "cpu" : "gpu");
  const [userAgent, system] = WEB_VIEW[platform];
  Object.defineProperty(navigator, "userAgent", { value: userAgent, configurable: true });
  Object.defineProperty(navigator, "platform", { value: system, configurable: true });
  if (app.status?.local) {
    state.instance = { ...state.instance, cloud: false };
    state.edition = "selfhost";
  }
  // Every feature flag `main_window.rs` sets.
  w.__agentesDesktop = Object.freeze({
    version: "1.4.0",
    platform,
    servers: true,
    files: true,
    connectorReturn: true,
    signedInLink: true,
    workspaces: true,
    appIcon: true,
    settings: 1,
    renderer,
    system: null,
    osVersion: platform === "mac" ? "15.1" : null,
    arch: "aarch64",
    windowButtons: platform === "windows",
  });
  w.__TAURI_INTERNALS__ = { invoke: (cmd: string, args: Record<string, unknown>) => answer(app, cmd, args) };
  root.dataset.desktop = platform;
  root.dataset.desktopRenderer = renderer;
  if (renderer === "cpu") holdSkies();
  root.toggleAttribute("data-fullscreen", app.fullscreen === true);
  // On Windows the page draws the window's buttons (ADR 0306), and the app tells it how the window is.
  if (platform === "windows") {
    root.dataset.windowButtons = "";
    root.toggleAttribute("data-maximized", app.maximized === true);
    root.toggleAttribute("data-system-bar", app.systemBar === true);
  }
  applyDesktopDevice(i18n, platform);
}

/**
 * The app's side of the four commands the page may call. `context_menu` draws the system's own menu and
 * `window_button` acts on the window, both outside the page: nothing to picture. Anything else it refuses, as an app
 * without it would.
 */
async function answer(app: DesktopApp, cmd: string, args: Record<string, unknown>): Promise<unknown> {
  if (cmd === "page_ready" || cmd === "context_menu" || cmd === "window_button") return undefined;
  if (cmd !== "this_mac") throw new Error(`${cmd}: not a command of the app`);
  const kind = (args.request as { kind?: string } | undefined)?.kind;
  const local = app.status?.local === true;
  if (kind === "status") return { orgs: [], agentsHere: !local, local, ...app.status };
  if (kind === "thisMacHealth") return app.health ?? { needs: 0, server: local };
  if (kind === "workspaces") return { servers: app.workspaces ?? [] };
  // The badge, the Go menu, notifications, opening the app's own windows: done, nothing to say.
  return {};
}
