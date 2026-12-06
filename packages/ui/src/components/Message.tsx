import {
  type CSSProperties,
  createContext,
  type HTMLAttributes,
  isValidElement,
  type PointerEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { cx } from "../cx";
import { movesByKeys } from "../device";
import { Icon, type IconName } from "../icons/Icon";
import { MenuAt } from "./Menu";
import { HOLD_SLOP, TIP_HOLD_MS, Tip } from "./Tip";

/**
 * How the rows under it are drawn. Every row reads it, so a view sets it once: `comfortable` keeps my rows on the right
 * in a gray bubble, `left` draws them as anyone's, `bubbles` puts everyone's words in a bubble, `compact` is one line a
 * row. No provider: `comfortable`.
 */
export interface MessageLook {
  style: "comfortable" | "left" | "bubbles" | "compact";
  /** My bubbles in `bubbles`: a tint of `mine`, or `mine` itself. */
  tone: "light" | "strong";
  /** The color of my bubbles in `bubbles`. */
  mine: string;
  /**
   * False where the name says nothing (a DM's two speakers): `bubbles` leaves it to screen readers. A row with no bubble
   * (a card alone) keeps it, ahead of its time, as anywhere else: a time alone beside a face reads as a broken line.
   */
  names: boolean;
  /** False where the sides say who spoke (a DM with mine on the right): the other side's rows show no face. */
  faces?: boolean;
}
export const MessageLookContext = createContext<MessageLook | null>(null);

/** What a row's `MessageText` holds besides its words in `bubbles`: the name on top, the time at the end. */
const BubbleContext = createContext<{ head: ReactNode; tail: ReactNode; quote?: ReactNode } | null>(null);

export interface MessageProps extends Omit<HTMLAttributes<HTMLElement>, "children"> {
  /** The avatar element. Omitted for grouped (continuation) messages. */
  avatar?: ReactNode;
  author: ReactNode;
  time: ReactNode;
  /**
   * A grouped row's time in its gutter, which never wraps: the clock without its day period (`formatClock`), as the
   * gutter is a face wide. `time` when absent.
   */
  gutterTime?: ReactNode;
  /**
   * Details behind the time, never in the header: "terça-feira, 14 de outubro
   * às 21:10 · sonnet 5.5 · 1.240 tokens · US$ 0,004". Shown in a tooltip on
   * hover or keyboard focus of the time (and read by screen readers).
   */
  meta?: ReactNode;
  /**
   * A faint word next to the time with a glass tip that says why (on hover
   * or keyboard focus): "entrou na conversa" on a reply nobody asked for.
   */
  note?: { label: ReactNode; tip: ReactNode };
  /**
   * A small glyph before the time that says where the message came from (an outside chat app), its words as its
   * accessible name. Unlike the head, it shows on every row: my own, grouped ones and bubbles.
   */
  mark?: ReactNode;
  /** A person-facing state on the header line, with an icon (or a `mark`, e.g. a PixelSpinner): "enviando…". */
  status?: { icon?: IconName; mark?: ReactNode; label: ReactNode };
  /** A new row: slides in (opacity/transform only; none with reduced motion). */
  entering?: boolean;
  /** Same author as the previous message: hide avatar and header (text keeps its column). */
  grouped?: boolean;
  /** Agent still writing: adds the `agent` cursor at the end of the text. */
  streaming?: boolean;
  /**
   * An agent at work before its first words: only its face shows, the name and time stay for screen readers until the
   * words arrive (the same row, so nothing moves).
   */
  waiting?: boolean;
  agent?: boolean;
  /**
   * The viewer's own row: on the right in a bubble (`MessageText`), no face or name on screen (both stay for screen
   * readers); the time goes under the bubble, a sending state in its place.
   */
  own?: boolean;
  /** An own row's place in a run of the viewer's rows: the corners it shares square off, the time shows under "end". */
  run?: "solo" | "start" | "mid" | "end";
  /** The message text (use `MessageText`), plus attachments or cards. */
  children: ReactNode;
  /** The message this one answers, in one line: on top of the words in a bubble, else above the row, joined to its face. */
  quote?: ReactNode;
  /** Nothing in a `MessageText` (a card, a picture): in `bubbles` its name and time stay above it, with no bubble. */
  bare?: boolean;
  /**
   * In `bubbles`, its one card (a request) is its bubble and carries its name and time: the row draws no line over it
   * (both stay for screen readers). A grouped row and my own keep theirs.
   */
  cardHead?: boolean;
  /** The name's color in `bubbles`, on a light and on a dark surface. */
  nameColor?: readonly [string, string];
  /** Lays the body out as a column (approval cards). */
  stacked?: boolean;
  /** Muted, at the end of the header's line, or in a grouped message's gutter (e.g. the receipt check). */
  aside?: ReactNode;
  /** A line under the message, the same on a first and a grouped one (e.g. a receipt with words). */
  foot?: ReactNode;
  /**
   * The row's actions for a finger, which has no hover: a long press on the row (not on a link, a button, a picture
   * or a video in it) opens these items (`MenuReactions`, `MenuItem`…) in a menu beside the row, under it or over it,
   * never on its text, and lights the row while it is open. A tap does what it does anywhere (opens a link, plays a
   * video). A mouse or a keyboard gets the row's bar (`.ac-msg__actions`) and the right click instead.
   */
  menu?: { label: string; items: ReactNode };
}

/**
 * A long press on these keeps the browser's own (select, open, save the picture), a popover's or a menu's trigger too
 * (`aria-haspopup`): no row menu opens.
 */
const OWN_PRESS =
  "a[href], button, input, textarea, select, label, summary, [role='button'], [tabindex='0'], [aria-haspopup], img, video, audio";

/**
 * The touch menu's reactions and most of two items (130px), 2px off the row and 8px inside the window. A row with less
 * room over and under it fills the screen, and the menu opens at the tap; with more, beside the row, and the rest of
 * its items scroll.
 */
const MENU_ROOM = 140;

/** A finger on the row itself, not on a link, a button or a picture in it. */
function rowPress(e: PointerEvent<HTMLElement>) {
  if (e.pointerType !== "touch") return false;
  // The menu's own presses bubble here through its portal.
  if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target)) return false;
  return e.target === e.currentTarget || !e.target.closest(OWN_PRESS);
}

/** Where the row's menu opens: beside the row's part on screen, or at the tap (`tap`, in the row). Null: off screen. */
function menuPlace(row: HTMLElement, tap: { x: number; y: number }) {
  const box = row.getBoundingClientRect();
  const top = Math.max(box.top, 0);
  const bottom = Math.min(box.bottom, window.innerHeight);
  if (bottom < top) return null;
  if (Math.max(top, window.innerHeight - bottom) < MENU_ROOM) return { x: box.left + tap.x, y: box.top + tap.y };
  return { x: box.left, y: top, width: box.width, height: bottom - top };
}

/** A chat line: avatar, author, time and text. Agents are told apart by the avatar only. */
export function Message({
  avatar,
  author,
  time,
  gutterTime,
  meta,
  note,
  mark,
  status,
  entering,
  grouped,
  streaming,
  waiting,
  agent,
  own,
  run = "solo",
  children,
  quote,
  bare,
  cardHead: headOnCard = false,
  nameColor,
  stacked,
  aside,
  foot,
  menu,
  className,
  onFocus,
  onBlur,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onClickCapture,
  onContextMenu,
  style,
  ...rest
}: MessageProps) {
  const look = useContext(MessageLookContext);
  const drawn = look?.style ?? "comfortable";
  // In `left` and `compact` a row of mine is a row like anyone's.
  const mine = own && (drawn === "comfortable" || drawn === "bubbles");
  const inBubble = drawn === "bubbles" && !bare;
  const cardHead = headOnCard && !grouped && !mine && drawn === "bubbles";
  const quoteInBubble = (inBubble || mine) && !bare;
  const tipId = useId();
  const noteId = useId();
  const row = useRef<HTMLElement>(null);
  const tap = useRef({ x: 0, y: 0 });
  // A finger held on the row: where it went down, and the timer that opens the menu.
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  // The press opened the menu: the click that ends it is the press's, not the row's.
  const held = useRef(false);
  const endPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(
    () => () => {
      if (press.current) clearTimeout(press.current.timer);
    },
    [],
  );
  const [menuAt, setMenuAt] = useState<ReturnType<typeof menuPlace>>(null);
  const openMenu = (x: number, y: number) => {
    endPress();
    const el = row.current;
    if (!el) return;
    held.current = true;
    // Whatever a held finger began to select (iOS) goes: the menu's Copiar texto copies it.
    window.getSelection()?.removeAllRanges();
    const box = el.getBoundingClientRect();
    tap.current = { x: x - box.left, y: y - box.top };
    setMenuAt(menuPlace(el, tap.current));
  };
  const menuOpen = Boolean(menu) && menuAt !== null;
  const footed = mine && !inBubble && (run === "end" || run === "solo");
  // A grouped row's receipt: in the gutter, or with no faces (so no gutter) on the line under the words.
  const groupedAside = Boolean(aside || mark) && grouped && !mine && !inBubble;
  const markNode = mark && <span className="ac-msg__mark">{mark}</span>;
  const gutterAside = groupedAside && look?.faces !== false;
  const footAside = groupedAside && look?.faces === false;
  // The keys' focus in my row: its head is hidden, so its time's details open under its bubble.
  const [keysIn, setKeysIn] = useState(false);
  useEffect(() => {
    if (!menuOpen) return;
    // The menu follows its row and closes when the row leaves the screen: a phone's keyboard going down resizes the
    // page, the list scrolls, or a row above changes height (a reply still being written).
    let frame = requestAnimationFrame(function follow() {
      const next = row.current && menuPlace(row.current, tap.current);
      setMenuAt((at) =>
        at && next && at.x === next.x && at.y === next.y && at.width === next.width && at.height === next.height
          ? at
          : next,
      );
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, [menuOpen]);
  const clock = meta ? (
    // Focusable so the details are reachable without a mouse. A bubble's time ends it: its details open to its left.
    <Tip
      className="ac-msg__time ac-msg__time--details"
      tip={meta}
      look="ac-msg__tip"
      align={inBubble ? "end" : "start"}
      tabIndex={grouped || mine ? -1 : 0}
      aria-describedby={tipId}
    >
      {time}
      <span id={tipId} hidden>
        {meta}
      </span>
    </Tip>
  ) : (
    <span className="ac-msg__time">{time}</span>
  );
  const statusNode = status && (
    <span className="ac-msg__status">
      {status.mark ?? (status.icon ? <Icon name={status.icon} size={14} /> : null)}
      {status.label}
    </span>
  );
  const head = (
    <div
      className={
        grouped || waiting || mine || cardHead
          ? "ac-visually-hidden"
          : inBubble
            ? "ac-msg__bubble-head"
            : "ac-msg__head"
      }
    >
      <span className="ac-msg__author">{author}</span>
      {!inBubble && !grouped && !waiting && !mine && markNode}
      {/* In a bubble the time is its last thing; my row's hidden head still reads it. */}
      {(!inBubble || mine) && clock}
      {note && (
        // Focusable so the reason is reachable without a mouse.
        <Tip
          className="ac-msg__note"
          tip={note.tip}
          look="ac-msg__note-tip ac-glass"
          align="center"
          delay={0}
          tabIndex={grouped ? -1 : 0}
          aria-describedby={noteId}
        >
          {note.label}
          <span id={noteId} hidden>
            {note.tip}
          </span>
        </Tip>
      )}
      {/* A run's earlier row of mine has no line under it once sent, so none while it sends: its hidden head
          reads the state out. */}
      {!footed && !inBubble && statusNode}
      {aside && !grouped && !mine && !inBubble && <span className="ac-msg__aside">{aside}</span>}
    </div>
  );
  // What a bubble ends with: the time, what the row is doing (a send in flight stands in the time's place, as under
  // a bubble of mine), and the receipt's mark.
  const stamp = inBubble ? (
    <span className="ac-msg__stamp">
      {markNode}
      {mine ? (
        (statusNode ?? (
          <Tip
            className="ac-msg__time ac-msg__time--details"
            tip={meta}
            look="ac-msg__tip"
            align="end"
            aria-hidden="true"
          >
            {time}
          </Tip>
        ))
      ) : (
        <>
          {clock}
          {statusNode}
        </>
      )}
      {aside && <span className="ac-msg__aside">{aside}</span>}
    </span>
  ) : null;
  // A time given as words, or as one element around them (`<time>`): the bubble's last line keeps exactly their room.
  const timeWords =
    typeof time === "string"
      ? time
      : isValidElement<{ children?: ReactNode }>(time) && typeof time.props.children === "string"
        ? time.props.children
        : undefined;
  const rowVars = {
    ...(inBubble && timeWords ? { "--stamp-text": JSON.stringify(timeWords) } : {}),
    ...(mine && drawn === "bubbles" ? { "--msg-mine": look?.mine } : {}),
    ...(nameColor && drawn === "bubbles" ? { "--msg-name": nameColor[0], "--msg-name-dark": nameColor[1] } : {}),
  };
  return (
    <article
      ref={row}
      className={cx(
        "ac-msg",
        agent && "ac-msg--agent",
        mine && "ac-msg--own",
        grouped && "ac-msg--grouped",
        streaming && "ac-msg--streaming",
        waiting && "ac-msg--waiting",
        entering && "ac-msg--enter",
        className,
      )}
      aria-busy={streaming || undefined}
      style={{ ...rowVars, ...style } as CSSProperties}
      data-look={look ? drawn : undefined}
      data-own={own && !mine ? "true" : undefined}
      data-tone={mine && drawn === "bubbles" ? look?.tone : undefined}
      data-names={inBubble && look?.names === false ? "false" : undefined}
      data-faces={look?.faces === false && !mine ? "false" : undefined}
      data-run={mine || drawn === "bubbles" ? run : undefined}
      data-menu-open={menuOpen ? "true" : undefined}
      data-hold-menu={menu ? "" : undefined}
      onFocus={(e) => {
        onFocus?.(e);
        if (footed) setKeysIn(movesByKeys());
      }}
      onBlur={(e) => {
        onBlur?.(e);
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setKeysIn(false);
      }}
      onPointerDown={(e) => {
        onPointerDown?.(e);
        endPress();
        held.current = false;
        if (!menu || !rowPress(e)) return;
        const { clientX: x, clientY: y } = e;
        press.current = { x, y, timer: setTimeout(() => openMenu(x, y), TIP_HOLD_MS) };
      }}
      onPointerMove={(e) => {
        onPointerMove?.(e);
        const at = press.current;
        if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > HOLD_SLOP) endPress();
      }}
      onPointerUp={(e) => {
        onPointerUp?.(e);
        endPress();
      }}
      onPointerCancel={(e) => {
        onPointerCancel?.(e);
        endPress();
      }}
      onClickCapture={(e) => {
        onClickCapture?.(e);
        if (!held.current) return;
        held.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onContextMenu={(e) => {
        onContextMenu?.(e);
        if (!menu) return;
        // A menu the page opened for this press is the only one: the hold's timer would open a second.
        if (e.defaultPrevented) return endPress();
        // Android's long press opens the page's menu (and selects a word): here it opens the row's, at once.
        if (press.current) openMenu(e.clientX, e.clientY);
        if (held.current) e.preventDefault();
      }}
      {...rest}
    >
      {quote && !quoteInBubble && <div className="ac-msg__reply">{quote}</div>}
      {drawn === "compact" && (
        <span className="ac-msg__clock" aria-hidden="true">
          {time}
        </span>
      )}
      {mine || look?.faces === false ? null : grouped ? (
        // Same width as the avatar column; the time shows here on hover (it's also in the hidden header). A grouped
        // row's receipt stands here too, always seen, the time appearing on its left: the row's bar, at its right
        // end, never covers it.
        <span
          className={cx("ac-msg__gutter", gutterAside && "ac-msg__gutter--aside")}
          aria-hidden={gutterAside ? undefined : true}
        >
          <Tip className="ac-msg__gutter-time" tip={meta} look="ac-msg__tip" aria-hidden="true">
            {gutterTime ?? time}
          </Tip>
          {gutterAside && (
            <span className="ac-msg__aside">
              {markNode}
              {aside}
            </span>
          )}
        </span>
      ) : (
        <span className="ac-msg__avatar">{avatar}</span>
      )}
      <div className="ac-msg__body" style={stacked ? { display: "flex", flexDirection: "column" } : undefined}>
        {(!inBubble || mine) && head}
        <BubbleContext.Provider
          value={
            inBubble || (quote && quoteInBubble)
              ? { head: inBubble && !mine ? head : null, tail: inBubble ? stamp : null, quote: quoteInBubble && quote }
              : null
          }
        >
          {children}
        </BubbleContext.Provider>
        {footed && (
          // The head (hidden) reads the time; here it is for the eye, its details on hover. One per run: its rows
          // are minutes apart at most (they group). The receipt's mark ends this line, so it never adds one. A
          // sending state stands in the same line's box, so the row keeps its size when the time takes its place.
          <div className="ac-msg__own-foot">
            {status ? (
              <span className="ac-msg__own-time ac-msg__status">
                {status.mark ?? (status.icon ? <Icon name={status.icon} size={14} /> : null)}
                {status.label}
              </span>
            ) : (
              <>
                {markNode}
                <Tip
                  className="ac-msg__own-time"
                  tip={meta}
                  look="ac-msg__tip"
                  align="end"
                  open={keysIn}
                  aria-hidden="true"
                >
                  {time}
                </Tip>
                {aside && <span className="ac-msg__aside">{aside}</span>}
              </>
            )}
          </div>
        )}
        {mine && !inBubble && !footed && markNode && <div className="ac-msg__own-foot">{markNode}</div>}
        {(foot || footAside) && (
          <div className="ac-msg__foot">
            {footAside && (
              <span className="ac-msg__aside">
                {markNode}
                {aside}
              </span>
            )}
            {foot}
          </div>
        )}
      </div>
      {menu &&
        menuAt &&
        // On the page itself: the row's containment (a list's `content-visibility`) would place a fixed box in it.
        createPortal(
          <MenuAt at={menuAt} onClose={() => setMenuAt(null)} follows label={menu.label} align="end">
            {menu.items}
          </MenuAt>,
          document.body,
        )}
    </article>
  );
}

export interface MessageTextProps extends HTMLAttributes<HTMLDivElement> {
  /** False on a second text in a row: in `bubbles` the name opens the first one only. */
  opens?: boolean;
  /** False on a first text with another under it: in `bubbles` the time ends the last one only. */
  closes?: boolean;
}

export function MessageText({ className, opens = true, closes = true, children, ...rest }: MessageTextProps) {
  const bubble = useContext(BubbleContext);
  return (
    <div className={cx("ac-msg__text", className)} {...rest}>
      {opens && bubble?.head}
      {opens && bubble?.quote && <div className="ac-msg__reply">{bubble.quote}</div>}
      {children}
      {closes && bubble?.tail}
    </div>
  );
}

/** "Hoje", "Ontem", a date. */
/** `day`: the day's ISO time, which the list's floating date reads while it scrolls (`data-day`). */
export function DayDivider({ children, day }: { children: ReactNode; day?: string }) {
  return (
    <div className="ac-divider" data-day={day}>
      {children}
    </div>
  );
}
