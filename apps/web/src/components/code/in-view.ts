import { useEffect, useState } from "react";

/**
 * Whether `el` is in view in `root` (the overview's scroller) while the page is shown, for a screen's stream (ADR 0215
 * §4). It is true at once, and false only after `graceMs` out of view or with the page hidden, so a scroll past or a
 * moment in another tab drops nothing; never false while `hold` (the person in control of the screen, or watching it in
 * full screen). Where nothing tells (no IntersectionObserver), always true.
 */
export function useInView(
  el: Element | null,
  root: Element | null,
  { graceMs = 1500, hold = false }: { graceMs?: number; hold?: boolean } = {},
) {
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    if (!el || typeof IntersectionObserver === "undefined") return;
    let crossing = true;
    let shown = document.visibilityState !== "hidden";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      if (crossing && shown) setSeen(true);
      else timer = setTimeout(() => setSeen(false), graceMs);
    };
    const watch = new IntersectionObserver(
      (entries) => {
        const last = entries[entries.length - 1];
        if (last) crossing = last.isIntersecting;
        update();
      },
      { root, threshold: 0 },
    );
    watch.observe(el);
    const onVisibility = () => {
      shown = document.visibilityState !== "hidden";
      update();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer);
      watch.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [el, root, graceMs]);
  return seen || hold;
}

/** A stage this person controls marks itself (`data-control`), as the desktop, the browser and a phone's screen do. */
const IN_CONTROL = "[data-control]";

/**
 * Whether this person holds the screen inside `el`: in control of it, or watching it in the browser's full screen;
 * `full` for a stage that fills the window by itself. A held screen keeps its stream when it leaves the view.
 */
export function useScreenHeld(el: Element | null, full = false) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!el) return;
    const read = () => {
      const fullScreen = document.fullscreenElement;
      setHeld(el.querySelector(IN_CONTROL) !== null || (fullScreen !== null && el.contains(fullScreen)));
    };
    read();
    const watch = typeof MutationObserver === "undefined" ? null : new MutationObserver(read);
    watch?.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-control"] });
    document.addEventListener("fullscreenchange", read);
    return () => {
      watch?.disconnect();
      document.removeEventListener("fullscreenchange", read);
    };
  }, [el]);
  return held || full;
}
