import { InfoHint } from "@agenteschat/ui";
import type { TFunction } from "i18next";
import { createContext, type ReactNode, useContext } from "react";

/** An ⓘ's accessible name ("About Show the agents in the notch") and the plain sentences it holds. */
export type Hint = { name: string; text: ReactNode };

/** The ⓘ for `label`, named after it in the reader's language and holding `text`. */
export const hintFor = (t: TFunction, label: string, text: ReactNode): Hint => ({
  name: t("common.about", { label }),
  text,
});

/**
 * Inside a page whose fixed head already names the section (the Settings dialog, ADR 0265 §6): a section's heading
 * keeps its line and its actions, not a second title.
 */
export const TitleInHead = createContext(false);

/**
 * A section's heading: title in the display face (the site's semibold), at most one line under it, its actions on the right as one line of
 * actions (`ac-acts`), on the lead's last line. Under a head that names the section (`TitleInHead`), only the line and
 * the actions.
 */
export function PrefHead({ title, lead, action }: { title: string; lead?: ReactNode; action?: ReactNode }) {
  const inHead = useContext(TitleInHead);
  if (inHead && !lead && !action) return null;
  return (
    <div className="dk-phead">
      <div>
        {!inHead && <h2>{title}</h2>}
        {lead && <p className="dk-lead">{lead}</p>}
      </div>
      {action && <span className="dk-phead__acts ac-acts">{action}</span>}
    </div>
  );
}

/** The small uppercase title over a card; what the card is for behind an ⓘ after it, never inside the heading. */
export function CardTitle({ children, hint }: { children: ReactNode; hint?: Hint }) {
  if (!hint) return <h3 className="dk-ctitle">{children}</h3>;
  return (
    <div className="dk-ctitle ac-hintline">
      <h3>{children}</h3>
      <InfoHint name={hint.name}>{hint.text}</InfoHint>
    </div>
  );
}

/** A neutral card of rows (never tinted by state). */
export const PrefCard = ({ children, padded }: { children: ReactNode; padded?: boolean }) => (
  <div className="dk-card" data-padded={padded || undefined}>
    {children}
  </div>
);

/**
 * Rows drawn inside this provider put their lead in a slot of its own (`.dk-crow__lead`): the Settings dialog gives
 * every picture one 32 px column, so each row's words start on the same line whatever leads it (ADR 0265 §6). Without
 * it a row's lead is its first child, as the sheets lay out.
 */
export const LeadSlot = createContext(false);

/**
 * One row: optional lead, a title with its ⓘ and one line under it, the control at the end. The line under the
 * title is for a state ("Turn on reach first."); what a setting does goes in the ⓘ. The end is a line of actions
 * (`ac-acts`): a ghost or icon button there reaches out to the same edge as a switch or a button.
 */
export function PrefRow({
  lead,
  title,
  hint,
  chip,
  desc,
  end,
  htmlFor,
  top,
  under,
  nested,
}: {
  lead?: ReactNode;
  /** Omitted: a row of one small line, or of a button alone. */
  title?: ReactNode;
  /** What the setting does, behind an ⓘ right after the title; with `htmlFor`, its id is `<htmlFor>-hint`. */
  hint?: Hint;
  /** On the title's line, after the ⓘ (a tool's state, "Soon"). */
  chip?: ReactNode;
  desc?: ReactNode;
  end?: ReactNode;
  /** The control's id: the title becomes its label. */
  htmlFor?: string;
  top?: boolean;
  /** A full-width line under the row (a warning). */
  under?: ReactNode;
  /** A setting that only applies while the row above is on: its words under that row's, no hairline between. */
  nested?: boolean;
}) {
  const slot = useContext(LeadSlot);
  const label =
    title == null ? null : htmlFor ? (
      <label htmlFor={htmlFor} className="dk-crow__title">
        {title}
      </label>
    ) : (
      <b className="dk-crow__title">{title}</b>
    );
  return (
    <div className="dk-crow" data-top={top || undefined} data-nested={nested || undefined}>
      {lead != null && lead !== false && (slot ? <span className="dk-crow__lead">{lead}</span> : lead)}
      <span className="dk-crow__text">
        {/* The ⓘ sits outside the label: the label stays the control's name, and a press on the ⓘ never
            reaches the control. */}
        {hint || chip ? (
          <span className="ac-hintline">
            {label}
            {hint && (
              <InfoHint name={hint.name} id={htmlFor && `${htmlFor}-hint`}>
                {hint.text}
              </InfoHint>
            )}
            {chip}
          </span>
        ) : (
          label
        )}
        {desc && <small>{desc}</small>}
      </span>
      {end && <span className="dk-crow__end ac-acts">{end}</span>}
      {under && <div className="dk-crow__under">{under}</div>}
    </div>
  );
}
