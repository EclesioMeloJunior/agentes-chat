import { type HTMLAttributes, type Ref, useCallback, useRef } from "react";
import { useScrollEdges } from "../hooks/useScrollEdges";

export interface ScrollAreaProps extends HTMLAttributes<HTMLElement> {
  /** The element it is: a `div`, or the page's `main`, a `section`. */
  as?: "div" | "main" | "section";
  ref?: Ref<HTMLElement>;
}

/**
 * A column that scrolls under a fixed head and over a fixed foot: what it holds fades out at the top once it scrolls
 * and at the bottom while there is more under it, never a hard cut under the head (`useScrollEdges` sets the flags,
 * `[data-scrollfade]` draws them as a mask that spares the scrollbar). An attribute, not a class: the column keeps the
 * class names the geometry check knows it by. The body of every dialog, sheet and details dialog; its own class sets
 * its padding and how far it fades (`--ac-fade`, 24px by default).
 */
export function ScrollArea({ as: Tag = "div", ref, ...rest }: ScrollAreaProps) {
  const own = useRef<HTMLElement | null>(null);
  useScrollEdges(own);
  const setRef = useCallback(
    (el: HTMLElement | null) => {
      own.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    },
    [ref],
  );
  return <Tag ref={setRef} data-scrollfade="" {...rest} />;
}
