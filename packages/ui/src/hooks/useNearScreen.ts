import { type RefObject, useEffect, useState } from "react";

/** Comes near this far before it scrolls into view, so what it loads is there when it arrives. */
const NEAR = "600px 0px";

/**
 * Whether `ref`'s element has come near the screen, once (it stays true): what a chat tile loads (a PDF's first page,
 * a video's first frame) waits for it, so a conversation with a hundred files costs nothing until scrolled to.
 * `skip`: true from the start (a viewer, already on screen).
 */
export function useNearScreen(ref: RefObject<Element | null>, skip = false): boolean {
  const [near, setNear] = useState(skip);
  useEffect(() => {
    if (near) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return setNear(true);
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        setNear(true);
        io.disconnect();
      },
      { rootMargin: NEAR },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, near]);
  return near;
}
