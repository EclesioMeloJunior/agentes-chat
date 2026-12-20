import type { ReactNode } from "react";

/** One reaction pill: an emoji (or icon) + count; pressed when it's mine. */
export function Reaction({
  pressed,
  count,
  label,
  title,
  children,
  onClick,
  disabled,
}: {
  pressed?: boolean;
  /** How many, as the person's language writes it ("1.284"). */
  count?: ReactNode;
  /** Accessible name: "Útil, 2". */
  label: string;
  /** Tooltip, e.g. who reacted. */
  title?: string;
  children?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="ac-react"
      aria-pressed={pressed}
      aria-label={label}
      title={title}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
      {count !== undefined && <span className="tabular">{count}</span>}
    </button>
  );
}

export function Reactions({ children, label }: { children: ReactNode; label: string }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a toolbar-like group of toggle buttons
    <div className="ac-reacts" role="group" aria-label={label}>
      {children}
    </div>
  );
}
