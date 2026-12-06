import { type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode, useRef } from "react";
import { cx } from "../cx";
import { Icon } from "../icons/Icon";
import { useMorph } from "../motion";

export interface EventPillProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  /** A request waiting for someone: its words in ink (the pulsing mark and a `primary` action say the rest). */
  waiting?: boolean;
  /** The event's mark (an `Icon`, `PixelStop`), quiet. */
  mark: ReactNode;
  /** One sentence: what happened ("You stopped Ada", "Routine «Sentry» delivered a report"). */
  children: ReactNode;
  time?: string;
  /** Its `EventPillAction`s and `EventPillMore`: words after the sentence, set apart by space. */
  actions?: ReactNode;
  /** Under the frame: the opened text, a reason's field. */
  below?: ReactNode;
  /** The pill drawn in its place by another component once its state changes (a request decided) glides and fades
   * from this one: the same key on both. */
  morphKey?: string;
  /** `talk`: one agent asking another ("Lodi ⇄ Nick"), its `mark` the two faces. */
  variant?: "line" | "talk";
  /** Said after the sentence only while it isn't done: at work, waiting on you, failed. */
  state?: { label: ReactNode; tone: "working" | "waiting" | "failed" };
}

/**
 * The one automatic line of a conversation (an agent stopped, a follow-up set, a request decided, one agent asking
 * another): centred, no frame and no hairlines, its sentence and what can be done about it as words. Never a voice,
 * never a card.
 */
export function EventPill({
  mark,
  children,
  time,
  actions,
  below,
  waiting = false,
  className,
  morphKey,
  variant = "line",
  state,
  ...rest
}: EventPillProps) {
  const ref = useRef<HTMLDivElement>(null);
  // A size or state change glides and fades in place (a request decided, a stop continued).
  useMorph(ref, { key: morphKey, live: waiting });
  return (
    <div
      ref={ref}
      className={cx(
        "ac-eventpill",
        waiting && "ac-eventpill--waiting",
        variant === "talk" && "ac-eventpill--talk",
        className,
      )}
      {...rest}
    >
      <span className="ac-eventpill__frame">
        <span className="ac-eventpill__main">
          <span className="ac-eventpill__mark">{mark}</span>
          <span className="ac-eventpill__text">{children}</span>
          {state && <span className={`ac-eventpill__state ac-eventpill__state--${state.tone}`}>{state.label}</span>}
          {time && <span className="ac-eventpill__time">{time}</span>}
        </span>
        {actions && <span className="ac-eventpill__actions">{actions}</span>}
      </span>
      {below}
    </div>
  );
}

export interface EventPillActionProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  lead?: ReactNode;
  /** What a request waiting for the viewer asks for ("Connect", "Continue now"): a soft tint, no border. */
  primary?: boolean;
}

/** One action of an `EventPill` ("Continue", "Add a reason", "Cancel"): its words, set apart from the next by space. */
export function EventPillAction({
  lead,
  primary = false,
  className,
  children,
  type = "button",
  ...rest
}: EventPillActionProps) {
  return (
    <button
      type={type}
      className={cx("ac-eventpill__action", primary && "ac-eventpill__action--primary", className)}
      {...rest}
    >
      {lead}
      {children}
    </button>
  );
}

/** The action that opens what the line leaves out ("Show", "See details") under the pill; its chevron turns. */
export function EventPillMore({
  open,
  className,
  children,
  ...rest
}: Omit<EventPillActionProps, "lead"> & { open: boolean }) {
  return (
    <EventPillAction aria-expanded={open} className={cx("ac-eventpill__more", className)} {...rest}>
      {children}
      <Icon name="chevronRight" size={14} className="ac-eventpill__chev" />
    </EventPillAction>
  );
}
