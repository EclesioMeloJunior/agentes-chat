import type { OpenTarget } from "@agenteschat/client/lib/notifications";
import { Link } from "@tanstack/react-router";
import type { MouseEventHandler, ReactNode } from "react";
import { useOrg } from "@/components/org-context";

/**
 * A link to a conversation (`OpenTarget`), in the house link style; its words come from `Trans`. A link among the
 * words, not a button: a long channel's name wraps with them.
 */
export function PlaceLink({
  target,
  className = "ac-link",
  onClick,
  children,
}: {
  target: OpenTarget;
  className?: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  children?: ReactNode;
}) {
  const { org } = useOrg();
  return (
    <Link
      to={target.to as never}
      params={{ orgId: org.id, ...("params" in target ? target.params : {}) } as never}
      search={(("search" in target && target.search) || {}) as never}
      className={className}
      onClick={onClick}
    >
      {children}
    </Link>
  );
}
