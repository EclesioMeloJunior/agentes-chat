import { Popover as RPopover } from "radix-ui";
import { type ReactNode, type RefObject, useCallback, useRef, useState } from "react";
import { cx } from "../cx";
import { focusHeld } from "../device";
import { EDGE_ROOM, fitsBeside } from "../floating";
import type { HoverCard } from "../hooks/useHoverCard";
import { useSideWithRoom } from "../hooks/useMatchMedia";
import { usePullToFit } from "../hooks/usePullToFit";

/** Contents that opened without taking the focus: closing gives none back. */
const keptFocus = new WeakSet<EventTarget>();

/**
 * Small popover (Radix Popover: opens from its trigger with Enter/Space or a
 * click, Esc closes, focus returns). Same surface as our menus. Controlled
 * with `open`/`onOpenChange`, or by `hover` for a card that also opens when the
 * pointer rests on its trigger (`useHoverCard`).
 */
export function Popover({
  trigger,
  children,
  label,
  side = "top",
  align = "start",
  className,
  open,
  onOpenChange,
  hover,
  moveFocus = hover?.open !== "hover",
  sideOffset = 6,
  anchor = false,
  placeBy,
  theme,
}: {
  /** A focusable element (a button with an accessible name). */
  trigger: ReactNode;
  children: ReactNode;
  /** Accessible name of the popover. */
  label: string;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  className?: string;
  /** By default, `hover` says: open however it opened. */
  open?: boolean;
  /** With `hover`, called after it. */
  onOpenChange?: (open: boolean) => void;
  hover?: HoverCard;
  /**
   * As it opens: focus goes to its first control, and back to the trigger when it closes. False for a card that
   * opens under a resting pointer (the default when `hover` opened it): whatever had focus (the box someone types
   * in) keeps it.
   */
  moveFocus?: boolean;
  /** How far from its trigger it opens (px): past a column the trigger sits in, so it covers none of it. */
  sideOffset?: number;
  /**
   * The trigger only places it: something else opens it (an item of a menu on that trigger), so a press on the trigger
   * keeps doing its own thing. Focus goes back to the trigger's button as it closes.
   */
  anchor?: boolean;
  /**
   * The box it opens beside instead of its trigger, which still opens it. Read each time the card renders: pass one ref
   * object for good, filled by the time the card opens, not a new object each render.
   */
  placeBy?: RefObject<HTMLElement | null>;
  /**
   * Drawn in the dark look whatever the app's, as what it opens from is (the computer's full screen dock, an island over
   * a dark room). Its card is on the page's floating layer, out of that island's tree, so it says so itself.
   */
  theme?: "dark";
}) {
  const placed = useSideWithRoom(side);
  const anchorBox = useRef<HTMLSpanElement>(null);
  // A card the room on its side cuts: on the other side if that holds it, else over its trigger by what it lacks.
  const {
    ref: pullRef,
    pull,
    side: flipped,
  } = usePullToFit("--radix-popover-content-available-height", { flip: !placeBy });
  // The hover card's ref rides on this stable one: a ref that changed each render would rerun `fit` and reset the pull.
  const hoverRef = useRef(hover?.content.ref);
  hoverRef.current = hover?.content.ref;
  // A card asked to open beside its trigger with room on neither side opens under it instead (`fitsBeside`).
  const [under, setUnder] = useState(false);
  const placing = useRef({ side: placed, sideOffset });
  placing.current = { side: placed, sideOffset };
  const fit = useCallback(
    (el: HTMLDivElement | null) => {
      hoverRef.current?.(el);
      pullRef(el);
      if (!el) {
        setUnder(false);
        return;
      }
      const { side: asked, sideOffset: gap } = placing.current;
      if (asked === "left" || asked === "right") {
        const at =
          anchorBox.current ??
          [...document.querySelectorAll("[aria-controls]")].find((t) => t.getAttribute("aria-controls") === el.id);
        if (at && !fitsBeside(at.getBoundingClientRect(), el.offsetWidth, gap, window.innerWidth)) setUnder(true);
      }
    },
    [pullRef],
  );
  return (
    <RPopover.Root
      open={open ?? (hover && hover.open !== false)}
      onOpenChange={(o) => {
        hover?.onOpenChange(o);
        onOpenChange?.(o);
      }}
    >
      {anchor ? (
        // A box of its own, measured to place the card: a menu's trigger takes no ref to measure.
        <RPopover.Anchor asChild>
          <span ref={anchorBox} className="ac-popover__anchor" data-state={open ? "open" : "closed"}>
            {trigger}
          </span>
        </RPopover.Anchor>
      ) : (
        // A hover card says more than a tip would: its trigger gets none (`installTitleTips`).
        <RPopover.Trigger asChild {...hover?.trigger} data-no-tip={hover ? "" : undefined}>
          {trigger}
        </RPopover.Trigger>
      )}
      {placeBy && <RPopover.Anchor virtualRef={placeBy as RefObject<HTMLElement>} />}
      <RPopover.Portal>
        <RPopover.Content
          className={cx("ac-menu ac-popover", className)}
          side={flipped ?? (under ? "bottom" : placed)}
          align={align}
          sideOffset={sideOffset - pull}
          collisionPadding={EDGE_ROOM}
          aria-label={label}
          role="dialog"
          data-theme={theme}
          {...hover?.content}
          ref={fit}
          onOpenAutoFocus={(e) => {
            if (moveFocus || !e.currentTarget) return;
            e.preventDefault();
            keptFocus.add(e.currentTarget);
          }}
          // Each opening's own content: by the time one closes, `moveFocus` may already say how the next one opens.
          onCloseAutoFocus={(e) => {
            if ((e.currentTarget && keptFocus.has(e.currentTarget)) || focusHeld()) e.preventDefault();
            else if (anchor) {
              // Radix gives focus back only to a trigger: an anchor's card would leave it on the page's body. A press
              // elsewhere that took the focus keeps it.
              e.preventDefault();
              const at = document.activeElement;
              const lost = !at || at === document.body || (e.currentTarget as Node | null)?.contains(at);
              if (lost) anchorBox.current?.querySelector<HTMLElement>("button")?.focus();
            }
          }}
        >
          {children}
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}
