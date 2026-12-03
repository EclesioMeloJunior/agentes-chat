import { typingInField } from "@agenteschat/ui";
import { inDesktopApp } from "@/lib/desktop";

/**
 * How tall the app may be while an on-screen keyboard covers the bottom of the page, or null when none does.
 * `layout` is the page's own height (`documentElement.clientHeight`). Safari on iOS keeps it when the keyboard opens
 * and shrinks only the visual viewport. Chrome on Android resizes the page itself (`interactive-widget` in
 * index.html), and a desktop has no such keyboard, so both get null. A pinch zoom shrinks the visual viewport too:
 * it gets null as well.
 */
export function keyboardShortens(layout: number, viewport: { height: number; scale: number }, typing: boolean) {
  if (!typing || Math.abs(viewport.scale - 1) > 0.01) return null;
  return layout - viewport.height > 1 ? Math.round(viewport.height) : null;
}

/**
 * While the keyboard is up, the shell fits the part of the screen above it (`--app-h`, read by `.shell`) and the page
 * stays at the top. Safari otherwise scrolls the whole page up by the keyboard's height, taking the header and its
 * menu button off screen, and often leaves it shifted after the keyboard closes. `<html data-keyboard>` marks the
 * time the keyboard is up. The desktop app keeps its own window height under its title bar. Returns the cleanup.
 *
 * Only for a field inside the shell. A dialog or a side panel (a thread) hangs from <body> at the window's full
 * height, which this leaves alone: holding the page at the top would keep its field under the keyboard, so Safari's
 * own scroll up to it stays.
 */
export function followKeyboard() {
  const viewport = window.visualViewport;
  if (!viewport || inDesktopApp()) return () => {};
  const root = document.documentElement;
  let up = false;
  const fit = (event: Event) => {
    const field = document.activeElement;
    const typing = typingInField(field);
    const height = keyboardShortens(root.clientHeight, viewport, typing && field?.closest(".shell") != null);
    if (height === null) {
      if (!up) return;
      up = false;
      root.style.removeProperty("--app-h");
      root.removeAttribute("data-keyboard");
      if (!typing) window.scrollTo(0, 0);
      return;
    }
    up = true;
    root.style.setProperty("--app-h", `${height}px`);
    root.setAttribute("data-keyboard", "");
    window.scrollTo(0, 0);
    // The shell just got shorter: a field low on a page would be left below its column's fold.
    if (event.type === "resize") field?.scrollIntoView({ block: "nearest" });
  };
  viewport.addEventListener("resize", fit);
  viewport.addEventListener("scroll", fit);
  return () => {
    viewport.removeEventListener("resize", fit);
    viewport.removeEventListener("scroll", fit);
    root.style.removeProperty("--app-h");
    root.removeAttribute("data-keyboard");
  };
}
