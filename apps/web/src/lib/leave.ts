/** The ghost of a panel that just closed, while it plays its exit; a panel opening in the same commit takes it away. */
let leaving: (() => void) | null = null;
/** What that ghost is a copy of. */
let leftFrom: readonly Element[] = [];

/**
 * Plays an element's exit after React removed it: a lifeless copy (inert, no handlers) takes its place where it was
 * (`<body>` for a side pane, the dialog for one hanging inside it) with `data-leaving`, keeping where its lists were
 * scrolled, until the exit ends. Its CSS decides the exit: no `[data-leaving]` animation (reduced motion, a test's DOM
 * with no styles) and the copy goes at once. Call it from a layout effect's cleanup, while the element is still in the
 * page.
 */
export function leaveAnimated(nodes: (Element | null | undefined)[]) {
  const live = nodes.filter((n): n is HTMLElement => n instanceof HTMLElement && n.isConnected);
  if (live.length === 0) return;
  const copies = live.map((node) => {
    const scrolled: [number, number][] = [];
    node.querySelectorAll("*").forEach((el, i) => {
      if (el.scrollTop > 0) scrolled.push([i, el.scrollTop]);
    });
    const copy = node.cloneNode(true) as HTMLElement;
    copy.inert = true;
    copy.removeAttribute("id");
    copy.setAttribute("aria-hidden", "true");
    copy.dataset.leaving = "";
    for (const el of copy.querySelectorAll("[data-dirty], [id]")) {
      el.removeAttribute("id");
      el.removeAttribute("data-dirty");
    }
    (node.parentElement ?? document.body).append(copy);
    const inside = copy.querySelectorAll("*");
    for (const [i, top] of scrolled) inside[i]?.scrollTo({ top });
    return copy;
  });
  const moving = copies.filter((c) => {
    const name = getComputedStyle(c).animationName;
    return name && name !== "none";
  });
  const done = () => {
    for (const c of copies) c.remove();
    if (leaving === done) leaving = null;
  };
  if (moving.length === 0) return done();
  leaving = done;
  leftFrom = live;
  // The longest exit is --dur-base (180ms); a hidden copy (a phone's scrim) never fires animationend.
  setTimeout(done, 400);
  queueMicrotask(() => {
    if (leaving === done) leaving = null;
  });
}

/**
 * A panel opening in the same commit another closed: the ghost goes and the new one skips its entrance. A ghost of
 * these very `nodes` is no other panel: React's StrictMode remounting it in development. It goes, and the panel keeps
 * its entrance.
 */
export function takeOverLeaving(nodes: (Element | null | undefined)[] = []): boolean {
  if (!leaving) return false;
  const self = nodes.some((n) => n && leftFrom.includes(n));
  leaving();
  return !self;
}

/** The rises a landing pane gives what comes into it (threads.css, `[data-landing]`), and their reduced-motion fade. */
const LANDING_RISES = new Set(["ac-msg-enter", "ac-fade-in"]);

/**
 * Ends a pane's landing (`data-landing`) once no rise it gave is still under way. Taking the attribute away cancels a
 * rise where it stands: a row that came in late (a thread's replies loading for a second) still waits out its delay
 * 6px down (`backwards`) and would snap up with every row above it. Rows that come in during the wait rise too, and the
 * landing ends after theirs. Returns what stops it (the pane closing).
 */
export function endLanding(pane: HTMLElement): () => void {
  let stopped = false;
  const end = () => {
    if (stopped) return;
    const rising =
      typeof pane.getAnimations === "function"
        ? pane
            .getAnimations({ subtree: true })
            .filter(
              (a) => a.playState === "running" && LANDING_RISES.has((a as Partial<CSSAnimation>).animationName ?? ""),
            )
        : [];
    if (rising.length === 0) {
      pane.removeAttribute("data-landing");
      return;
    }
    void Promise.allSettled(rising.map((a) => a.finished)).then(end);
  };
  end();
  return () => {
    stopped = true;
  };
}
