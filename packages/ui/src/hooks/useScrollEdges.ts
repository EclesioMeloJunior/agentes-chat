import { type RefObject, useLayoutEffect } from "react";

/**
 * A column that scrolls on its own fades out at an edge only while there is more to scroll past it (no hard cut): sets
 * `data-fade-top` and `data-fade-bottom` on it from its scroll position, which its CSS turns into a mask (`ScrollArea`
 * and `[data-scrollfade]`, the sidebar's list, a new agent's card). A row that scrolls sideways (`axis: "x"`) gets
 * `data-fade-start` and `data-fade-end` (a new agent's band on a narrow phone). Checked on scroll, when it or its
 * children resize, when a child comes or goes, and when `deps` change (content that swaps without resizing them).
 */
export function useScrollEdges(
  ref: RefObject<HTMLElement | null>,
  deps: readonly unknown[] = [],
  axis: "x" | "y" = "y",
) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Written only when it changes: a scroll calls this on every frame.
    const flag = (key: string, on: boolean) => {
      if (el.dataset[key] !== String(on)) el.dataset[key] = String(on);
    };
    const edges = () => {
      if (axis === "x") {
        flag("fadeStart", el.scrollLeft > 1);
        flag("fadeEnd", el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
        return;
      }
      flag("fadeTop", el.scrollTop > 1);
      flag("fadeBottom", el.scrollTop + el.clientHeight < el.scrollHeight - 1);
    };
    edges();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(edges);
    ro?.observe(el);
    for (const child of Array.from(el.children)) ro?.observe(child);
    // A row added or taken away changes how far it scrolls without resizing it or the rows it already had: the new
    // ones are watched too, the gone ones no longer.
    const mo =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver((records) => {
            for (const r of records) {
              for (const n of Array.from(r.addedNodes)) if (n.nodeType === 1) ro?.observe(n as Element);
              for (const n of Array.from(r.removedNodes)) if (n.nodeType === 1) ro?.unobserve(n as Element);
            }
            edges();
          });
    mo?.observe(el, { childList: true });
    el.addEventListener("scroll", edges, { passive: true });
    return () => {
      ro?.disconnect();
      mo?.disconnect();
      el.removeEventListener("scroll", edges);
    };
  }, [ref, axis, ...deps]);
}
