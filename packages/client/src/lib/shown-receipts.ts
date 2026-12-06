import type { AgentAction } from "../api/types";
import { actionCardOf } from "./action-cards";
import { handedTasksOf } from "./issues";

// Its own module, not actions.ts: the start bundle imports actions.ts, and action-cards is a page's weight.
/**
 * The changes a reply shows receipts for, the same on the web and the phone. Not what it learned or how it works
 * (`memory.*`, `skill.*`): its own words say it, and the tools card lists the call. Not what a card on the reply already
 * applied with its own Undo (a settings or workspace card), nor a task it handed on, whose chip stands for it.
 */
export function shownReceipts(m: { actions?: readonly AgentAction[] | null; meta?: Record<string, unknown> | null }) {
  const card = actionCardOf(m.meta)?.kind;
  const handed = new Set(handedTasksOf(m.meta).map((h) => h.issueId));
  return (m.actions ?? []).filter(
    (a) =>
      !a.kind.startsWith("memory.") &&
      !a.kind.startsWith("skill.") &&
      !(card === "settings_proposal" && a.kind === "agent.settings_changed") &&
      !(card === "workspace_action" && a.kind === "workspace.changed") &&
      !(a.kind === "issue.created" && handed.has(a.target.id)),
  );
}
