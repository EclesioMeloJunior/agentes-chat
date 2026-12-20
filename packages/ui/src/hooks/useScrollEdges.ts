import { type RefObject, useLayoutEffect } from "react";

type Entry = { el: HTMLElement; axis: "x" | "y" };

/**
 * Shared ResizeObserver + batched read-then-write scheduler across all `useScrollEdges` instances.
 * Reading `scrollHeight`/`clientHeight` and writing `dataset.fade*` one observer at a time interleaves layout
 * reads with style invalidations (forcing dozens of RecalcStyle passes during a conversation switch). Batching
 * all pending containers into a single read pass followed by a single write pass eliminates layout thrashing.
 */
const observed = new Map<Element, Entry>();
const queued = new Map<HTMLElement, "x" | "y">();
let flushScheduled = false;
let sharedRo: ResizeObserver | null = null;
let sharedRoCtor: typeof ResizeObserver | null = null;

function applyEdges(entries: readonly Entry[]) {
  const reads: { el: HTMLElement; axis: "x" | "y"; start: boolean; end: boolean }[] = [];
  // Phase 1: batch all layout reads together before touching any DOM attribute.
  for (const { el, axis } of entries) {
    if (!el.isConnected) continue;
    if (axis === "x") {
      reads.push({
        el,
        axis,
        start: el.scrollLeft > 1,
        end: el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
      });
    } else {
      reads.push({
        el,
        axis,
        start: el.scrollTop > 1,
        end: el.scrollTop + el.clientHeight < el.scrollHeight - 1,
      });
    }
  }
  // Phase 2: batch all DOM dataset writes, skipping unchanged flags to avoid pointless style invalidations.
  for (const r of reads) {
    const startKey = r.axis === "x" ? "fadeStart" : "fadeTop";
    const endKey = r.axis === "x" ? "fadeEnd" : "fadeBottom";
    const startVal = String(r.start);
    const endVal = String(r.end);
    if (r.el.dataset[startKey] !== startVal) r.el.dataset[startKey] = startVal;
    if (r.el.dataset[endKey] !== endVal) r.el.dataset[endKey] = endVal;
  }
}

function flushQueued() {
  flushScheduled = false;
  if (queued.size === 0) return;
  const batch: Entry[] = [];
  for (const [el, axis] of queued) batch.push({ el, axis });
  queued.clear();
  applyEdges(batch);
}

function scheduleEdges(el: HTMLElement, axis: "x" | "y") {
  queued.set(el, axis);
  if (flushScheduled) return;
  flushScheduled = true;
  queueMicrotask(flushQueued);
}

function getResizeObserver(): ResizeObserver | null {
  if (typeof ResizeObserver === "undefined") return null;
  if (sharedRo && sharedRoCtor === ResizeObserver) return sharedRo;
  sharedRo?.disconnect();
  sharedRoCtor = ResizeObserver;
  sharedRo = new ResizeObserver((entries) => {
    const batch = new Map<HTMLElement, "x" | "y">();
    if (!entries || entries.length === 0) {
      for (const owner of observed.values()) batch.set(owner.el, owner.axis);
    } else {
      for (const entry of entries) {
        const owner = observed.get(entry.target);
        if (owner) batch.set(owner.el, owner.axis);
      }
    }
    if (batch.size === 0) return;
    const list: Entry[] = [];
    for (const [el, axis] of batch) list.push({ el, axis });
    applyEdges(list);
  });
  for (const node of observed.keys()) sharedRo.observe(node);
  return sharedRo;
}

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
    const entry: Entry = { el, axis };
    applyEdges([entry]);

    const ro = getResizeObserver();
    const watched = new Set<Element>();
    const watch = (node: Element) => {
      if (!ro || watched.has(node)) return;
      watched.add(node);
      observed.set(node, entry);
      ro.observe(node);
    };
    const unwatch = (node: Element) => {
      if (!ro || !watched.has(node)) return;
      watched.delete(node);
      if (observed.get(node) === entry) observed.delete(node);
      ro.unobserve(node);
    };

    watch(el);
    for (const child of Array.from(el.children)) watch(child);

    // A row added or taken away changes how far it scrolls without resizing it or the rows it already had: the new
    // ones are watched too, the gone ones no longer.
    const mo =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver((records) => {
            for (const r of records) {
              for (const n of Array.from(r.addedNodes)) if (n.nodeType === 1) watch(n as Element);
              for (const n of Array.from(r.removedNodes)) if (n.nodeType === 1) unwatch(n as Element);
            }
            scheduleEdges(el, axis);
          });
    mo?.observe(el, { childList: true });
    const onScroll = () => applyEdges([entry]);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      for (const node of watched) {
        if (observed.get(node) === entry) observed.delete(node);
        ro?.unobserve(node);
      }
      watched.clear();
      queued.delete(el);
      mo?.disconnect();
      el.removeEventListener("scroll", onScroll);
    };
  }, [ref, axis, ...deps]);
}
