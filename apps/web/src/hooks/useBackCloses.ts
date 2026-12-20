import { type RouterHistory, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { COMPACT_QUERY, NAV_ID } from "@/components/NavDrawer";

/**
 * What a history Back closes before it leaves the page: a dialog, a menu, a picker's list, a side pane (`SidePanel`),
 * the phone's navigation drawer. One Radix keeps through its exit (`data-state="closed"`) is already going.
 */
const OVERLAYS = `[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], dialog[open], .thread-panel, #${NAV_ID}[data-open="true"]`;

/** The open overlays, bottom first: each opens after (and portals after) the one it opened from. */
export function openOverlays(doc: Document = document): Element[] {
  return Array.from(doc.querySelectorAll(OVERLAYS)).filter((el) => !el.closest('[data-state="closed"]'));
}

/** The overlay on top. */
export function topOverlay(doc: Document = document): Element | null {
  return openOverlays(doc).at(-1) ?? null;
}

/**
 * Closes `top` the way Esc does, so each overlay's own rules hold (unsaved edits ask first, a menu over a dialog goes
 * first). The key goes to what has the focus when that is in the overlay or drives it (a combobox's list), else to the
 * overlay itself. False when nothing took the key.
 */
export function escapeOverlay(top: Element): boolean {
  const focus = document.activeElement;
  const drives = focus && top.id && focus.getAttribute("aria-controls") === top.id;
  const target = focus && (top.contains(focus) || drives) ? focus : top;
  const key = new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true });
  target.dispatchEvent(key);
  return key.defaultPrevented;
}

/**
 * A narrow or touch screen, where each overlay gets its own history entry (`overlayEntries`). Holding a Back there
 * (`holdBackForOverlays`) shows: Safari's edge swipe animates to the page before, then the router's step forward
 * snaps back to this one.
 */
export const OVERLAY_ENTRY_QUERY = `${COMPACT_QUERY}, (hover: none)`;
let entryQuery: MediaQueryList | undefined;
const overlayEntriesHere = () => {
  if (typeof window.matchMedia !== "function") return false;
  entryQuery ??= window.matchMedia(OVERLAY_ENTRY_QUERY);
  return entryQuery.matches;
};

/**
 * A history Back (the title bar's ‹, the menus' Voltar, a mouse's side button, Alt+←) closes the overlay on top and
 * stays on the page; with nothing open it leaves as always. An overlay the URL holds open (`data-in-address`: a thread,
 * an agent's page) lets the Back through, which closes it by moving the URL. Forward and links are never held, nor is
 * anything where overlays have entries of their own (`entries`). Returns the undo.
 */
export function holdBackForOverlays(history: RouterHistory, entries = overlayEntriesHere): () => void {
  // A Back let through after the Esc found no taker skips this hold only: other blockers (unsaved edits) still ask.
  let passing = false;
  return history.block({
    enableBeforeUnload: false,
    blockerFn: ({ action }) => {
      if (action !== "BACK" || entries()) return false;
      if (passing) {
        passing = false;
        return false;
      }
      const top = topOverlay();
      if (!top || top.matches("[data-in-address]")) return false;
      // The browser is on the entry before until the router steps forward again: a close that writes the URL (a
      // details dialog's `?open=`) waits for that, or it would write over the entry before.
      window.addEventListener(
        "popstate",
        () => {
          if (!top.isConnected || escapeOverlay(top)) return;
          passing = true;
          history.back();
        },
        { once: true },
      );
      return true;
    },
  });
}

/** Marks an overlay's entry in `history.state`: how many overlay entries there are up to and including it. */
const MARK = "__acOverlay";
/**
 * No entry for a picker's list (it opens and closes as the person types), what the URL already holds open, or what
 * sits inside another overlay (a menu sheet's groups): the Esc of the overlay around it reaches it first.
 */
const noEntry = (el: Element) =>
  el.matches('[role="listbox"], [data-in-address]') || el.parentElement?.closest(OVERLAYS) != null;

type HistoryWrite = (state: unknown, unused: string, url?: string | URL | null) => void;
type HistoryWindow = Pick<Window, "history" | "addEventListener" | "removeEventListener">;

/**
 * On a narrow or touch screen, each overlay that opens pushes a history entry at the same address, so a Back (Safari's
 * edge swipe, Android's Back) pops it and closes the overlay the way Esc does, with nothing to undo. Closing it any
 * other way (a tap, Esc, a link) steps back over its entry, so the next Back leaves the page at once. The router never
 * sees these entries: their pops end here, and a write while one is up (a page change, a dialog dropping its `?open=`)
 * first steps back to the page's own entry, so no two entries show the same page. A reload on one steps back too.
 *
 * Installed before the router's history, so this popstate listener runs before the router's. Returns the undo.
 */
export function overlayEntries(
  win: HistoryWindow = window,
  entries = overlayEntriesHere,
  doc: Document = document,
): () => void {
  const h = win.history;
  const ownPush = h.pushState;
  const ownReplace = h.replaceState;
  const push: HistoryWrite = ownPush.bind(h);
  const replace: HistoryWrite = ownReplace.bind(h);
  const state = () => (h.state ?? {}) as Record<string, unknown>;
  const markOf = () => Number(state()[MARK] ?? 0);

  /** Open overlays with an entry, bottom first. */
  let held: Element[] = [];
  /** Overlay entries above the page's own, at the current position. */
  let depth = 0;
  /** The page entry's key: overlay entries copy it, so a pop that lands on another key left the page. */
  let pageKey: unknown;
  /** A step back of ours is on its way: writes from elsewhere wait for it. */
  let stepping = false;
  const waiting: Array<() => void> = [];
  /**
   * Overlays that took no Esc from a Back get no entry again while they stay open, so they can't trap the person. Only
   * while open: the drawer's element stays in the page, and one refusal (a dialog over it still on its way out holds
   * its Esc) must not leave it without an entry for good.
   */
  const refused = new Set<Element>();

  const stepBack = (to: number) => {
    stepping = true;
    h.go(to - depth);
  };

  const settle = () => {
    if (stepping || (depth === 0 && !entries())) return;
    const open = openOverlays(doc);
    held = held.filter((el) => open.includes(el));
    for (const el of refused) if (!open.includes(el)) refused.delete(el);
    if (depth > held.length) return stepBack(held.length);
    if (!entries()) return;
    for (const el of open) {
      if (held.includes(el) || refused.has(el) || noEntry(el)) continue;
      if (depth === 0) pageKey = state().__TSR_key;
      // Pushed first: a push the browser refuses (Safari caps pushes per window of time) throws before the count moves.
      push({ ...state(), [MARK]: depth + 1 }, "");
      held.push(el);
      depth += 1;
    }
  };

  // A write that copies `history.state` while an overlay's entry is up must not mark the page's entry as one.
  const unmarked = (written: unknown) => {
    if (!written || typeof written !== "object" || !(MARK in written)) return written;
    const { [MARK]: _, ...rest } = written as Record<string, unknown>;
    return rest;
  };
  const wait = (write: HistoryWrite): HistoryWrite =>
    function (this: History, written, unused, url) {
      const args = [unmarked(written), unused, url] as const;
      if (depth === 0 && !stepping) return write(...args);
      waiting.push(() => write(...args));
      held = [];
      if (!stepping) stepBack(0);
    };
  h.pushState = wait(push);
  h.replaceState = wait(replace);

  const onPop = (e: Event) => {
    const mark = markOf();
    if (depth === 0 && mark === 0 && !stepping) return;
    if (state().__TSR_key !== pageKey) {
      // Left the page (a long press on Back picked an older one): the router's.
      depth = 0;
      held = [];
      stepping = false;
      waiting.length = 0;
      return;
    }
    e.stopImmediatePropagation();
    const from = depth;
    depth = mark;
    if (stepping) {
      stepping = false;
      if (waiting.length && depth > 0) return stepBack(0);
      for (const write of waiting.splice(0)) write();
    } else if (mark < from) {
      // No settle here: what the Esc closes is still in the page until it renders, and its change settles anyway.
      for (const el of held.splice(mark).reverse()) if (el.isConnected && !escapeOverlay(el)) refused.add(el);
      return;
    }
    settle();
  };
  win.addEventListener("popstate", onPop);

  const watch = new MutationObserver(settle);
  const observeOpts: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-state", "data-open", "open"],
  };
  let observing = false;
  const syncWatch = () => {
    // On wide desktop viewports with a pointer, overlays don't push history entries: skip observing the whole DOM tree
    // so conversation switches don't construct thousands of mutation records for nothing.
    const needed = entries !== overlayEntriesHere || entries() || depth > 0;
    if (needed && !observing) {
      watch.observe(doc.documentElement, observeOpts);
      observing = true;
    } else if (!needed && observing) {
      watch.disconnect();
      observing = false;
    }
  };
  syncWatch();
  const mq = entries === overlayEntriesHere && typeof window.matchMedia === "function" ? entryQuery : undefined;
  mq?.addEventListener?.("change", syncWatch);

  // Reloaded on an overlay's entry: the overlay is gone, so its entry goes too.
  if (markOf() > 0) {
    pageKey = state().__TSR_key;
    depth = markOf();
    syncWatch();
    settle();
  }

  return () => {
    mq?.removeEventListener?.("change", syncWatch);
    watch.disconnect();
    win.removeEventListener("popstate", onPop);
    h.pushState = ownPush;
    h.replaceState = ownReplace;
  };
}

/** `holdBackForOverlays` for the app's router, once in the shell. */
export function useBackCloses() {
  const router = useRouter();
  useEffect(() => holdBackForOverlays(router.history), [router]);
}
