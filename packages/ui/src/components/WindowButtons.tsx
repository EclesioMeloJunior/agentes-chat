import type { MouseEvent, PointerEvent } from "react";
import { cx } from "../cx";
import { Icon } from "../icons/Icon";

/** Each button's name, in the person's language (the app's words: the kit says none of its own). */
export interface WindowButtonsWords {
  minimize: string;
  maximize: string;
  /** The middle button's name while the window is maximized. */
  restore: string;
  close: string;
}

export interface WindowButtonsProps {
  words: WindowButtonsWords;
  /** The window fills its screen: the middle button puts it back (`restore`), its mark two squares. */
  maximized?: boolean;
  /** Another window has the focus: the marks rest, as Windows' own do. */
  inactive?: boolean;
  /** Over a deep ground of the page's own (a sky): white marks on light plates, the same in both themes. */
  onDark?: boolean;
  onMinimize: () => void;
  /** Maximizes the window, or puts it back when `maximized`. */
  onMaximize: () => void;
  onClose: () => void;
  className?: string;
}

/** A press keeps the focus where it was (the composer, a field): the window's buttons never take it, as Windows'. */
const keepFocus = (e: MouseEvent) => e.preventDefault();
/** The page never hears a press on them: an open dialog or menu, which closes on a press outside it, stays open. */
const keepPress = (e: PointerEvent) => e.stopPropagation();

/**
 * The window's minimize, maximize and close where the app draws them itself: the desktop app on Windows, whose window
 * has no title bar of its own (ADR 0306). Windows' tall caption buttons, 46 wide and as high as the title bar's 48,
 * flush with the window's top right corner and over whatever the page lays out (`--z-window`), as the system's own are
 * over a page: a pointer thrown into the corner of a maximized window closes it. Our marks on our grid; the close
 * button turns red under the pointer, as Windows'. Out of the keyboard's order, like Windows' (Alt+F4 and Win+↑↓ are
 * the keyboard's), and a press never moves the focus nor reaches the page: they work over an open dialog, which stays
 * open. The app may report the pointer over the middle one itself (`html[data-snap]`, where its Snap Layouts zone
 * lies): it shows the same plate. How the window is comes from `useWindowLook`.
 */
export function WindowButtons({
  words,
  maximized,
  inactive,
  onDark,
  onMinimize,
  onMaximize,
  onClose,
  className,
}: WindowButtonsProps) {
  const middle = maximized ? words.restore : words.maximize;
  return (
    <div className={cx("ac-winbtns", inactive && "ac-winbtns--inactive", onDark && "ac-winbtns--on-dark", className)}>
      <button
        type="button"
        className="ac-winbtn"
        tabIndex={-1}
        aria-label={words.minimize}
        title={words.minimize}
        onMouseDown={keepFocus}
        onPointerDown={keepPress}
        onClick={onMinimize}
      >
        <Icon name="windowMinimize" size={16} />
      </button>
      <button
        type="button"
        className="ac-winbtn ac-winbtn--max"
        tabIndex={-1}
        aria-label={middle}
        title={middle}
        onMouseDown={keepFocus}
        onPointerDown={keepPress}
        onClick={onMaximize}
      >
        <Icon name={maximized ? "windowRestore" : "windowMaximize"} size={16} />
      </button>
      <button
        type="button"
        className="ac-winbtn ac-winbtn--close"
        tabIndex={-1}
        aria-label={words.close}
        title={words.close}
        onMouseDown={keepFocus}
        onPointerDown={keepPress}
        onClick={onClose}
      >
        <Icon name="windowClose" size={16} />
      </button>
    </div>
  );
}
