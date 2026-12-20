import { Icon, type IconName } from "@agenteschat/ui";
import type { ReactNode } from "react";

/** A dialog footer's note: a quiet 16 px icon on the words' first line, the footer's buttons outside it. */
export function FootNote({ icon = "info", children }: { icon?: IconName; children: ReactNode }) {
  return (
    <span className="ac-iconline">
      <Icon name={icon} size={16} tone="faint" />
      <span>{children}</span>
    </span>
  );
}
