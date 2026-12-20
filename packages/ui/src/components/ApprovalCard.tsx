import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "../cx";
import { Icon } from "../icons/Icon";
import { Chip } from "./Chip";

export type ApprovalStatus = "waiting" | "approved" | "refused";

export interface ApprovalCardProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  status: ApprovalStatus;
  /** Who asks, e.g. <><b>Ada</b> pede aprovação</>. */
  who: ReactNode;
  /** Chip text: "Aguardando você", "Expira em 23 h", "Aprovado por você · agora". */
  statusLabel?: ReactNode;
  /** Asked while nobody was watching ("rotina «X»", "sem ninguém acompanhando"): on the line of who asks. */
  origin?: ReactNode;
  /** The action in human words: "Fazer merge do PR #42 em main". Omitted on the compact decided card. */
  title?: ReactNode;
  /** The action itself as a block (an email as it will be), right under the title. */
  action?: ReactNode;
  /** Exact detail (tool, target, expiry). */
  detail?: ReactNode;
  /** Why the agent asks (what it found, why this action): after the action, before the buttons. */
  why?: ReactNode;
  /** Buttons: "Aprovar …" (primary), "Recusar", "Ver diff" (ghost). */
  actions?: ReactNode;
  /**
   * The rest, in a ⋯ at the end of the same row (a `MoreMenu`: "Always approve this", "Change when asked"), so the card
   * keeps one row of actions.
   */
  more?: ReactNode;
  /** Small agent avatar before `who` (list pages). */
  avatar?: ReactNode;
  /** Decided cards shrink to one line. */
  compact?: boolean;
  wide?: boolean;
  /** Decorative backdrop at the top of the card (the agent's pixel sky while it waits). */
  sky?: ReactNode;
  as?: "div" | "article";
}

/**
 * A human approval for a sensitive action, inside the chat. Neutral card with
 * the agent's cut corner; the only color is the status chip.
 */
export function ApprovalCard({
  status,
  who,
  statusLabel,
  origin,
  why,
  title,
  action,
  detail,
  actions,
  more,
  avatar,
  compact,
  wide,
  sky,
  as: Tag = "div",
  className,
  ...rest
}: ApprovalCardProps) {
  const icon = status === "waiting" ? "waiting" : status === "approved" ? "check" : "close";
  const tone = status === "waiting" ? "waiting" : status === "approved" ? "done" : "neutral";
  return (
    <Tag
      className={cx("ac-approval ac-msgcard", compact && "ac-approval--done", wide && "ac-approval--wide", className)}
      role={Tag === "div" ? "group" : undefined}
      {...rest}
    >
      {sky}
      <div className={cx("ac-approval__head", !!statusLabel && "ac-tailrow")}>
        {avatar}
        <span className="ac-approval__who">
          {who}
          {origin && (
            <span className="ac-approval__origin">
              {" · "}
              <Icon name="routines" size={14} />
              {origin}
            </span>
          )}
        </span>
        {statusLabel && (
          <Chip icon={icon} tone={tone} className="ac-tail">
            {statusLabel}
          </Chip>
        )}
      </div>
      {title && <p className="ac-approval__title">{title}</p>}
      {action && <div className="ac-approval__action">{action}</div>}
      {detail && <p className="ac-approval__detail">{detail}</p>}
      {why && <p className="ac-approval__why">{why}</p>}
      {(actions || more) && (
        <div className="ac-approval__actions ac-acts">
          {actions}
          {more && <span className="ac-approval__more">{more}</span>}
        </div>
      )}
    </Tag>
  );
}
