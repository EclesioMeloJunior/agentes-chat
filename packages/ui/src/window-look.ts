import { useSyncExternalStore } from "react";

/**
 * How the window is, where the page draws the window's buttons itself (`WindowButtons`, the desktop app on Windows,
 * ADR 0306): the app says it on `<html>` (title_bar.rs), and a page in full screen knows it by `data-fullscreen`.
 */
export interface WindowLook {
  /** `data-maximized`: the middle button restores the window. */
  maximized: boolean;
  /** `data-window-inactive`: another window has the focus, the marks rest. */
  inactive: boolean;
  /** `data-system-bar`: the system's own title bar shows, with its buttons: the page draws none. */
  systemBar: boolean;
  /** `data-fullscreen`: no title bar at all, no buttons. */
  fullScreen: boolean;
}

const ATTRIBUTES = ["data-maximized", "data-window-inactive", "data-system-bar", "data-fullscreen"];
const STILL: WindowLook = { maximized: false, inactive: false, systemBar: false, fullScreen: false };
let last = STILL;

/** The same object while nothing changed, as `useSyncExternalStore` wants. */
function snapshot(): WindowLook {
  const root = document.documentElement;
  const now: WindowLook = {
    maximized: root.hasAttribute("data-maximized"),
    inactive: root.hasAttribute("data-window-inactive"),
    systemBar: root.hasAttribute("data-system-bar"),
    fullScreen: root.hasAttribute("data-fullscreen"),
  };
  const same = (Object.keys(now) as (keyof WindowLook)[]).every((key) => now[key] === last[key]);
  if (!same) last = now;
  return last;
}

function subscribe(changed: () => void): () => void {
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ATTRIBUTES });
  return () => watch.disconnect();
}

/** How the window is now, again on each change the app tells the page. */
export function useWindowLook(): WindowLook {
  return useSyncExternalStore(subscribe, snapshot, () => STILL);
}
