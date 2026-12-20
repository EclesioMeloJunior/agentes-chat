import { type RefObject, useEffect, useState } from "react";

/** The ends of a sideways scroller with more past them; undefined: it all fits, or it isn't drawn yet. */
export type ScrollSides = "start" | "end" | "both" | undefined;

type Target = { el: HTMLElement; set: (next: ScrollSides) => void };

/** Shared ResizeObserver across all `useScrollSides` instances to batch reads into one pass. */
const targets = new Map<Element, Target>();
let sharedRo: ResizeObserver | null = null;
let sharedRoCtor: typeof ResizeObserver | null = null;

function readSides(el: HTMLElement): ScrollSides {
  const start = el.scrollLeft > 1;
  const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
  return start && end ? "both" : start ? "start" : end ? "end" : undefined;
}

function getResizeObserver(): ResizeObserver | null {
  if (typeof ResizeObserver === "undefined") return null;
  if (sharedRo && sharedRoCtor === ResizeObserver) return sharedRo;
  sharedRo?.disconnect();
  sharedRoCtor = ResizeObserver;
  sharedRo = new ResizeObserver((entries) => {
    const batch = new Set<Target>();
    if (!entries || entries.length === 0) {
      for (const t of targets.values()) batch.add(t);
    } else {
      for (const entry of entries) {
        const t = targets.get(entry.target);
        if (t) batch.add(t);
      }
    }
    const results: { set: (next: ScrollSides) => void; next: ScrollSides }[] = [];
    for (const t of batch) {
      if (!t.el.isConnected) continue;
      results.push({ set: t.set, next: readSides(t.el) });
    }
    for (const r of results) r.set(r.next);
  });
  for (const node of targets.keys()) sharedRo.observe(node);
  return sharedRo;
}

/**
 * Which ends of a sideways scroller have more past them, kept as it scrolls or resizes (and as its content does):
 * what fades at its edges and which arrows it offers (a carousel, the task board, a table in a message).
 */
export function useScrollSides(ref: RefObject<HTMLElement | null>): ScrollSides {
  const [sides, setSides] = useState<ScrollSides>(undefined);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSides(readSides(el));
    const ro = getResizeObserver();
    // The shared observer reports a new target once it is laid out, every target in one read before paint. Reading it
    // here as well would force a layout per scroller while a page mounts: every table of a conversation, on each
    // switch back to it (React runs a revealed page's effects again).
    if (!ro) measure();
    const target: Target = { el, set: setSides };
    const child = el.firstElementChild;
    if (ro) {
      targets.set(el, target);
      ro.observe(el);
      if (child) {
        targets.set(child, target);
        ro.observe(child);
      }
    }
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      if (ro) {
        if (targets.get(el) === target) targets.delete(el);
        ro.unobserve(el);
        if (child) {
          if (targets.get(child) === target) targets.delete(child);
          ro.unobserve(child);
        }
      }
      el.removeEventListener("scroll", measure);
    };
  }, [ref]);
  return sides;
}
