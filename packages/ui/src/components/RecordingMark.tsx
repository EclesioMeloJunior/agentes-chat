import { cx } from "../cx";

export interface RecordingMarkProps {
  /** "Recording", from the app. */
  label: string;
  /** How long it has recorded ("12:04"), from the app's clock. Left out: the dot and the word alone. */
  time?: string;
  /** `sm`: in a bar or a small window. `dot`: the dot alone (a sidebar row), its word for screen readers and on hover. */
  size?: "md" | "sm" | "dot";
  className?: string;
}

/**
 * A call is being recorded: a red dot that breathes, the word and how long. Everyone in the call sees it while the
 * recording runs. The time keeps its width, so the ticking clock never moves what sits beside it.
 */
export function RecordingMark({ label, time, size = "md", className }: RecordingMarkProps) {
  const dot = size === "dot";
  return (
    <span
      className={cx("ac-rec-mark", size !== "md" && `ac-rec-mark--${size}`, className)}
      data-recording-mark=""
      title={dot ? label : undefined}
    >
      <span className="ac-rec-mark__dot" aria-hidden="true" />
      <span className={dot ? "ac-visually-hidden" : "ac-rec-mark__label"}>{label}</span>
      {!dot && time !== undefined && (
        <span className="ac-rec-mark__time" aria-hidden="true">
          {time}
        </span>
      )}
    </span>
  );
}
