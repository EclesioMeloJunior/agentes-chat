import { type CSSProperties, type KeyboardEvent, type PointerEvent, type Ref, useEffect, useRef } from "react";
import { cx } from "../cx";
import { ENGLISH_RESIZE_HINT, useKitWords } from "./KitWords";

/** Two taps of a finger or a pen this close in time (ms) and place (px) are a double tap (touch has no dblclick). */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 8;
/** The steps an arrow takes with Shift held. */
const SHIFT_STEPS = 4;

export interface ResizeHandleProps {
  /** `x` sizes a width (the handle stands upright between the two), `y` a height (it lies across). */
  axis: "x" | "y";
  /**
   * Whose size it is: the pane `before` the handle, which a drag right or down grows (the default), or the one `after`
   * it, which a drag left or up grows (a panel docked on the right, a drawer at the foot). Right to left, x is
   * mirrored.
   */
  grows?: "before" | "after";
  /** The size now, in px. */
  value: number;
  min: number;
  max: number;
  /**
   * The size on the screen where the window decides it (a column that takes the room left over, a panel held to half
   * the window), read when a drag or a key press starts. Without it, `value`.
   */
  measure?: () => number;
  /**
   * The size as it changes: at most once an animation frame while dragging, and on each key. A caller that sets a CSS
   * variable here renders nothing while the pointer moves.
   */
  onResize: (size: number) => void;
  /** The size to keep: once when a drag that moved it is let go, and on each key. */
  onCommit?: (size: number) => void;
  /** After every drag, kept or given up, and every key: what the drag drew on the screen can go. */
  onEnd?: () => void;
  /** Back to the default size: a double click or a double tap. */
  onReset?: () => void;
  /** An arrow key's step, in px; with Shift, four of them. */
  step?: number;
  /** Its name: what it sizes. */
  label: string;
  /** Its tooltip: how to use it (the kit's words' `resizeHint` without it). */
  title?: string;
  /**
   * `gutter`: the 8 px between two panes, in the layout. `edge`: over a pane's edge, placed absolutely by the caller's
   * class, taking no room.
   */
  variant?: "gutter" | "edge";
  className?: string;
  style?: CSSProperties;
  ref?: Ref<HTMLDivElement>;
}

/** A drag under way. */
interface Drag {
  el: HTMLDivElement;
  pointer: number;
  /** Where the pointer went down. */
  x: number;
  y: number;
  /** What a move right (down, on y) does to the size: 1 grows it, -1 shrinks it. */
  sign: number;
  from: number;
  to: number;
  /** The size `onResize` was given last. */
  shown: number;
  /** The animation frame that shows `to`, or 0. */
  frame: number;
}

/**
 * The edge between two panes that sizes one of them, with a mouse, a pen or a finger: the size follows the pointer
 * (`onResize`) and is kept where it is let go (`onCommit`); taken away by the browser (a call comes in, the window
 * loses it), it goes back where it started. The arrows move it a step (Shift, four), Home and End take it to its least
 * and its most, Enter keeps it as it is; a double click or a double tap gives back the default (`onReset`). The press
 * is the handle's alone: it selects no text and starts nothing under it, and its click goes no further (a column's
 * name beside it orders nothing). Nothing shows until the pointer is on it: then a bar of ink along it, whole while it
 * moves or holds the keys; under a finger, always there, faint.
 */
export function ResizeHandle({
  axis,
  grows = "before",
  value,
  min,
  max,
  measure,
  onResize,
  onCommit,
  onEnd,
  onReset,
  step = 16,
  label,
  title,
  variant = "gutter",
  className,
  style,
  ref,
}: ResizeHandleProps) {
  const words = useKitWords();
  const drag = useRef<Drag | null>(null);
  // A finger's or a pen's last tap: the first half of a double tap.
  const tap = useRef<{ at: number; x: number; y: number } | null>(null);
  // What pressed it last: a mouse's double click is the browser's to tell, a finger's or a pen's is counted here.
  const device = useRef("");
  // Gone in the middle of a drag: no frame left to run.
  useEffect(
    () => () => {
      if (drag.current) cancelAnimationFrame(drag.current.frame);
      drag.current = null;
    },
    [],
  );

  const clamp = (size: number) => Math.round(Math.min(max, Math.max(min, size)));
  /** Where a drag or a key starts: the size on the screen where the caller measures it, else the value. */
  const start = () => {
    const measured = measure?.();
    return clamp(measured !== undefined && Number.isFinite(measured) ? measured : value);
  };
  /** 1 when a move right (down, on y) grows the size, -1 when it shrinks it: the pane after, or x right to left. */
  const growth = (el: Element) =>
    (grows === "after" ? -1 : 1) * (axis === "x" && getComputedStyle(el).direction === "rtl" ? -1 : 1);
  const show = (d: Drag, size: number) => {
    d.shown = size;
    d.el.setAttribute("aria-valuenow", String(size));
    onResize(size);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const was = drag.current;
    if ((e.pointerType === "mouse" && e.button !== 0) || (was && was.pointer !== e.pointerId)) return;
    // The press is the handle's alone: it selects no text and starts nothing under it (a row's drag, a header's sort).
    e.preventDefault();
    e.stopPropagation();
    if (was) cancelAnimationFrame(was.frame);
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    el.dataset.active = "";
    device.current = e.pointerType;
    const from = start();
    drag.current = {
      el,
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      sign: growth(el),
      from,
      to: from,
      shown: from,
      frame: 0,
    };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const to = clamp(d.from + (axis === "x" ? e.clientX - d.x : e.clientY - d.y) * d.sign);
    if (to === d.to) return;
    d.to = to;
    // One layout a frame, however fast the pointer reports.
    if (d.frame) return;
    d.frame = requestAnimationFrame(() => {
      d.frame = 0;
      if (drag.current === d && d.to !== d.shown) show(d, d.to);
    });
  };
  /** A finger's or a pen's tap that dragged nothing: a second one soon after, in the same place, is a double tap. */
  const tapped = (e: PointerEvent<HTMLDivElement>, d: Drag) => {
    const near = (x: number, y: number) => Math.hypot(e.clientX - x, e.clientY - y) <= DOUBLE_TAP_PX;
    const first = tap.current;
    const at = performance.now();
    tap.current = null;
    if (!near(d.x, d.y)) return;
    if (first && at - first.at <= DOUBLE_TAP_MS && near(first.x, first.y)) {
      onReset?.();
      return;
    }
    tap.current = { at, x: e.clientX, y: e.clientY };
  };
  /** The drag is over: let go, the size is kept; taken away by the browser, it goes back where it started. */
  const finish = (e: PointerEvent<HTMLDivElement>, keep: boolean) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    cancelAnimationFrame(d.frame);
    if (d.el.hasPointerCapture?.(e.pointerId)) d.el.releasePointerCapture(e.pointerId);
    delete d.el.dataset.active;
    const size = keep ? d.to : d.from;
    // What it ends at is on the screen: the last move no frame has drawn yet or, given up, the size it started at.
    if (d.shown !== size || d.to !== size) show(d, size);
    if (keep && d.to !== d.from) onCommit?.(size);
    onEnd?.();
    if (keep && (e.pointerType === "touch" || e.pointerType === "pen")) tapped(e, d);
  };
  /** The size a key asks for, or null for a key that isn't the handle's. */
  const keyed = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return null;
    const keys = axis === "x" ? { less: "ArrowLeft", more: "ArrowRight" } : { less: "ArrowUp", more: "ArrowDown" };
    if (e.key === keys.less || e.key === keys.more) {
      const steps = (e.key === keys.more ? 1 : -1) * (e.shiftKey ? SHIFT_STEPS : 1);
      return start() + steps * step * growth(e.currentTarget);
    }
    if (e.key === "Home") return min;
    if (e.key === "End") return max;
    // Enter keeps the size the screen shows now.
    if (e.key === "Enter") return start();
    return null;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const asked = keyed(e);
    if (asked === null) return;
    e.preventDefault();
    const size = clamp(asked);
    e.currentTarget.setAttribute("aria-valuenow", String(size));
    onResize(size);
    onCommit?.(size);
    onEnd?.();
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a separator that moves is a control with a value, which `hr` is not.
    <div
      ref={ref}
      className={cx("ac-resize", `ac-resize--${axis}`, `ac-resize--${variant}`, className)}
      style={style}
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuenow={clamp(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      title={title ?? words.resizeHint ?? ENGLISH_RESIZE_HINT}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, true)}
      onPointerCancel={(e) => finish(e, false)}
      onLostPointerCapture={(e) => finish(e, false)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        // A finger's or a pen's double tap is counted above: once, even where the browser also tells a double click.
        if (device.current !== "touch" && device.current !== "pen") onReset?.();
      }}
      onKeyDown={onKeyDown}
    />
  );
}
