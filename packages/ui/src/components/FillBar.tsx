import type { CSSProperties, ReactNode } from "react";
import { cx } from "../cx";
import { Icon } from "../icons/Icon";
import type { PlanLevel } from "../plan-state";

/** A colour of its own for a bar: one for both themes, or `deep` on the light theme and `light` on the dark. */
export type FillTone = string | { light: string; deep: string };

const toneVars = (tone: FillTone | undefined): CSSProperties | undefined =>
  tone === undefined
    ? undefined
    : ({
        "--fill-light": typeof tone === "string" ? tone : tone.light,
        "--fill-deep": typeof tone === "string" ? tone : tone.deep,
      } as CSSProperties);

/**
 * A bar as tall as a small control with its words inside (Uso's lists): `value` of `max` from the start in a light
 * shade of `tone` (ink without one), the rest a faint tint of it. `rest="used"`: the rest is used up, so it is hatched
 * (a plan's window, whose fill is what is left). `mark`: a line at that percent, where the time left until it renews
 * stands, so a fill past it lasts. `tag`: a label at the end (when it renews). `level` colours it near a limit, amber
 * then red (`planLevel`). `value` null: not known now, a dotted bar with no fill. The words stay ink on any fill.
 */
export function FillBar({
  value,
  max = 100,
  label,
  valueText,
  tone,
  rest = "plain",
  mark,
  level,
  tag,
  end,
  className,
  children,
}: {
  value: number | null;
  max?: number;
  /** What the bar is, for a screen reader: its words are only drawn. */
  label: string;
  /** Its value in words for a screen reader ("19% livre"), when the number alone says less. */
  valueText?: string;
  tone?: FillTone;
  rest?: "plain" | "used";
  /** Where the line stands, in percent from the start; none without one. */
  mark?: number | null;
  level?: PlanLevel;
  tag?: ReactNode;
  /** A number at the end (tokens), past the words. */
  end?: ReactNode;
  className?: string;
  /** The words at the start: a name, a logo or a face before it. */
  children: ReactNode;
}) {
  const exact = value !== null && max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const look = {
    className: cx("ac-fillbar", className),
    style: toneVars(tone),
    "data-rest": rest,
    "data-toned": tone === undefined ? undefined : "",
    "data-level": level && level !== "ok" ? level : undefined,
  };
  const body = (
    <>
      {/* Anything above zero keeps a visible sliver, so 0.9% doesn't read as empty. */}
      {exact > 0 && <span className="ac-fillbar__fill" style={{ width: `${exact}%` }} />}
      {/* The rest used up: hatched from where the fill ends, never under it. */}
      {value !== null && rest === "used" && exact < 100 && (
        <span className="ac-fillbar__used" style={{ left: `${exact}%` }} />
      )}
      {mark !== undefined && mark !== null && (
        <span className="ac-fillbar__mark" style={{ left: `${Math.max(0, Math.min(100, mark))}%` }} />
      )}
      <span className="ac-fillbar__words" aria-hidden="true">
        {children}
      </span>
      {end !== undefined && end !== null && (
        <span className="ac-fillbar__end" aria-hidden="true">
          {end}
        </span>
      )}
      {tag !== undefined && tag !== null && (
        <span className="ac-fillbar__tag" aria-hidden="true">
          {tag}
        </span>
      )}
    </>
  );
  // Not known now: a picture of its words, no value to read.
  if (value === null)
    return (
      <div {...look} data-unknown="" role="img" aria-label={label}>
        {body}
      </div>
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: the native <meter> has a native look we never show
    <div
      {...look}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
    >
      {body}
    </div>
  );
}

/** One window of a plan, or a month's budget, as a `LimitBar` draws it. */
export interface LimitSegment {
  key: string;
  /** "Semana", "5 horas", "Orçamento". */
  name: string;
  /** Its number after the name: "19% livre", or for one read too long ago when that was. */
  amount: string;
  /** What is left of it now (0–100); null: its reading is too old to say. */
  left: number | null;
  /** Where the time left until it renews stands (0–100): what is left past it lasts. Null: not known. */
  pace: number | null;
  /** How long until it renews ("1 d 4 h"); null: not known. */
  renews: string | null;
  /** The whole segment in words, for a screen reader. */
  label: string;
  level: PlanLevel;
}

/**
 * Where an account's limits stand now, one bar per window side by side (a row of them wraps when the room runs out):
 * what is left in its colour, what is used hatched, a line where the time left stands (what is left past it lasts until
 * it renews) and when it renews at its end. Amber, then red, near the limit, as a plan meter's bars.
 */
export function LimitBar({
  segments,
  tone,
  label,
  className,
}: {
  segments: readonly LimitSegment[];
  tone?: FillTone;
  /** What the bars are ("Limites de lena@example.com"). */
  label: string;
  className?: string;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of meters, not a form's fieldset
    <div className={cx("ac-limitbar", className)} role="group" aria-label={label}>
      {segments.map((s) => (
        <FillBar
          key={s.key}
          value={s.left}
          label={s.label}
          valueText={s.amount}
          tone={tone}
          rest="used"
          mark={s.pace}
          level={s.level}
          tag={
            s.renews ? (
              <>
                <Icon name="refresh" size={14} />
                {s.renews}
              </>
            ) : null
          }
        >
          <span>{s.name}</span>
          <b className="ac-fillbar__amount">{s.amount}</b>
        </FillBar>
      ))}
    </div>
  );
}
