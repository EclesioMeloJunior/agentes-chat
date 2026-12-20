import { useCallback, useEffect, useState } from "react";
import { inDesktopApp, thisMac } from "@/lib/desktop";

/**
 * The call in a window of its own, over other tabs and apps (ADR 0297): Chrome's Document Picture-in-Picture window
 * in the browser, which also opens by itself when the person switches tabs mid-call (the media session's
 * `enterpictureinpicture`, offered to pages that use the microphone); in the desktop app, its own window floats small
 * and always on top. Elsewhere (Safari, Firefox) the small window stays on the page.
 */

interface DocumentPip {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
  window: Window | null;
}

const documentPip = (): DocumentPip | null =>
  typeof window !== "undefined"
    ? ((window as { documentPictureInPicture?: DocumentPip }).documentPictureInPicture ?? null)
    : null;

/** The desktop app floats its window for a call (`callFloat` in `window.__agentesDesktop`); older apps don't. */
export const desktopFloatsCalls = () =>
  inDesktopApp() && (window as { __agentesDesktop?: { callFloat?: unknown } }).__agentesDesktop?.callFloat === true;

export type PopOutKind = "window" | "desktop" | null;

/** How this device pops a call out, if it can. */
export const popOutKind = (): PopOutKind => (desktopFloatsCalls() ? "desktop" : documentPip() ? "window" : null);

/** The size the popped-out window opens at. */
export const POP_OUT_SIZE = { width: 360, height: 270 } as const;

/** The page's styles and its theme on another document, so the call looks the same there. */
export function copyLook(from: Document, to: Document) {
  for (const attr of Array.from(from.documentElement.attributes))
    to.documentElement.setAttribute(attr.name, attr.value);
  for (const sheet of Array.from(from.styleSheets)) {
    try {
      const style = to.createElement("style");
      style.textContent = Array.from(sheet.cssRules, (r) => r.cssText).join("\n");
      to.head.append(style);
    } catch {
      // A sheet from another origin can't be read: linked again instead.
      if (sheet.href) {
        const link = to.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        to.head.append(link);
      }
    }
  }
  to.body.classList.add("call-pop-out");
}

export interface PopOut {
  kind: PopOutKind;
  /** The browser's own window the call shows in now, if any. */
  win: Window | null;
  /** The desktop app's window floats with the call alone. */
  floating: boolean;
  open(): Promise<void>;
  close(): void;
}

/** One call window at a time: the browser's, or the desktop app's floating one. `inCall`: closed when the call ends. */
export function usePopOut(inCall: boolean): PopOut {
  const [win, setWin] = useState<Window | null>(null);
  const [floating, setFloating] = useState(false);
  const kind = popOutKind();

  const open = useCallback(async () => {
    if (kind === "desktop") {
      await thisMac.callFloat(true);
      setFloating(true);
      return;
    }
    const pip = documentPip();
    if (!pip || pip.window) return;
    const next = await pip.requestWindow(POP_OUT_SIZE);
    copyLook(document, next.document);
    next.addEventListener("pagehide", () => setWin(null), { once: true });
    setWin(next);
  }, [kind]);

  const close = useCallback(() => {
    if (floating) {
      void thisMac.callFloat(false).catch(() => {});
      setFloating(false);
    }
    win?.close();
    setWin(null);
  }, [floating, win]);

  // The call ended or I left: its window goes with it.
  useEffect(() => {
    if (!inCall && (win || floating)) close();
  }, [inCall, win, floating, close]);

  // Switching tabs mid-call opens the call's window by itself, where the browser offers it.
  useEffect(() => {
    if (!inCall || kind !== "window" || typeof navigator === "undefined" || !navigator.mediaSession) return;
    const session = navigator.mediaSession as MediaSession & {
      setActionHandler(action: string, handler: (() => void) | null): void;
    };
    try {
      session.setActionHandler("enterpictureinpicture", () => void open().catch(() => {}));
    } catch {
      // This browser has no such action: the Pop out button still does it.
      return;
    }
    return () => {
      try {
        session.setActionHandler("enterpictureinpicture", null);
      } catch {}
    };
  }, [inCall, kind, open]);

  return { kind, win, floating, open, close };
}
