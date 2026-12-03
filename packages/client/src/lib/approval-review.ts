import type { Approval, RunStep } from "../api/types";
import { approvalAction, approvalTraits } from "./approval-kind";
import { approvalLetter, approvalReadsOnly } from "./approval-words";

/**
 * A request as the review on the Approvals page reads it: where it acts, the text it will publish, what it does
 * to the outside and whether it can be undone, and the run's steps before and after the decision.
 */

/** Values that hold the text the action writes (a comment, a review, a message, a page): the longest one wins. */
const TEXT_KEYS = ["body", "text", "content", "comment", "message", "markdown", "description", "note"];

/** The text the action will publish, when one of its values is it (an email shows as the email instead). */
export function approvalText(a: Pick<Approval, "params" | "email">): { key: string; text: string } | null {
  if (a.email) return null;
  let best: { key: string; text: string } | null = null;
  for (const [key, value] of Object.entries(a.params ?? {})) {
    if (!TEXT_KEYS.includes(key.toLowerCase()) || typeof value !== "string") continue;
    const text = value.trim();
    if (text && (!best || text.length > best.text.length)) best = { key, text };
  }
  return best;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) =>
  typeof v === "number" ? String(v) : typeof v === "string" && /^\d+$/.test(v.trim()) ? v.trim() : null;

/**
 * Where the action lands, short: "acme/loja #45" (a repository and its issue or pull request), "acme/loja",
 * "#infra", a path; null when its values don't say.
 */
export function approvalTarget(a: Pick<Approval, "params">): string | null {
  const p = a.params ?? {};
  const owner = str(p.owner) ?? str(p.org);
  const repo = str(p.repo) ?? str(p.repository);
  const number =
    num(p.issue_number) ?? num(p.issueNumber) ?? num(p.pull_number) ?? num(p.pullNumber) ?? num(p.number) ?? num(p.pr);
  const full = repo ? (owner && !repo.includes("/") ? `${owner}/${repo}` : repo) : null;
  if (full) return number ? `${full} #${number}` : full;
  const channel = str(p.channel);
  if (channel) return channel.startsWith("#") ? channel : `#${channel}`;
  return str(p.path) ?? str(p.project) ?? null;
}

/** What the action does to the outside: leaves the company, goes to production, sends nothing, only reads. */
export type ApprovalEffect = "external" | "production" | "unsent" | "readsOnly";
/** Whether it can be undone. */
export type ApprovalUndo = "irreversible" | "reversible" | "deletable";

export function approvalEffects(a: Pick<Approval, "tool" | "scope" | "params" | "connector">): {
  effect: ApprovalEffect | null;
  undo: ApprovalUndo | null;
} {
  const traits = approvalTraits(a);
  const effect: ApprovalEffect | null = traits.includes("production")
    ? "production"
    : traits.includes("external")
      ? "external"
      : traits.includes("unsent")
        ? "unsent"
        : approvalReadsOnly(a)
          ? "readsOnly"
          : // A connector's write lands in a service outside the app.
            a.connector && approvalAction(a) === "other"
            ? "external"
            : null;
  const undo: ApprovalUndo | null = traits.includes("irreversible")
    ? "irreversible"
    : traits.includes("deletable")
      ? "deletable"
      : traits.includes("reversible")
        ? "reversible"
        : null;
  return { effect, undo };
}

/**
 * The run's steps split at the request: what the agent did before it asked, and after the decision (the approved
 * action and what followed). A run that asked several times splits at this request's own time.
 */
export function stepsAround(
  steps: RunStep[],
  a: Pick<Approval, "createdAt" | "decidedAt" | "status">,
): { before: RunStep[]; after: RunStep[] } {
  const asked = new Date(a.createdAt).getTime();
  const decided = a.decidedAt ? new Date(a.decidedAt).getTime() : null;
  const at = (s: RunStep) => new Date(s.createdAt).getTime();
  const later = a.status === "approved" && decided !== null ? steps.filter((s) => at(s) >= decided) : [];
  // The approved call was made before the ask and answered after the decision: it reads after, with its result.
  const answered = new Set(later.flatMap((s) => (s.kind === "tool_result" ? [s.data.toolUseId] : [])));
  const held = (s: RunStep) => s.kind === "tool_call" && answered.has(s.data.toolUseId);
  return {
    before: steps.filter((s) => at(s) <= asked && !held(s)),
    after: [...steps.filter((s) => at(s) < (decided ?? 0) && held(s)), ...later],
  };
}

/**
 * Where a request acts, for the line under its title: the repository ("acme/loja"), the channel ("#infra") or the
 * path, without the number the title already says; null when its values don't say.
 */
export function approvalPlace(a: Pick<Approval, "params">): string | null {
  const p = a.params ?? {};
  const owner = str(p.owner) ?? str(p.org);
  const repo = str(p.repo) ?? str(p.repository);
  if (repo) return owner && !repo.includes("/") ? `${owner}/${repo}` : repo;
  const channel = str(p.channel);
  if (channel) return channel.startsWith("#") ? channel : `#${channel}`;
  return str(p.path) ?? str(p.project) ?? null;
}

/** What the text a request writes is, for its label (`approval.change.*`). */
export type ApprovalChangeKind = "description" | "comment" | "message" | "text";

/**
 * The text a request will write, shown before anyone decides (ADR 0273): a pull request's or an issue's new
 * description, a comment, a message; an email and a letter show as themselves instead. Null when it writes no text.
 */
export function approvalChange(
  a: Pick<Approval, "tool" | "params" | "email"> & Partial<Pick<Approval, "connector">>,
): { kind: ApprovalChangeKind; key: string; text: string } | null {
  if (a.email || approvalLetter(a)) return null;
  const found = approvalText(a);
  if (!found) return null;
  const tool = a.tool.toLowerCase();
  const key = found.key.toLowerCase();
  const kind: ApprovalChangeKind = /comment|review/.test(tool)
    ? "comment"
    : /pull_request|issue/.test(tool) && (key === "body" || key === "description")
      ? "description"
      : /message|post|send|chat/.test(tool)
        ? "message"
        : "text";
  return { kind, key: found.key, text: found.text };
}

/** The one warning a request carries, when it has one worth saying: production, leaving the company, no way back. */
export type ApprovalWarning = "production" | "leaves" | "noUndo" | "revert" | "unsent";

/**
 * Its warning line (ADR 0273): what approving does that can't be taken back or reaches outside, from what the request
 * says (`approvalTraits`), never guessed. A merge says it can be reverted; a request with nothing to warn of says
 * nothing. `tone`: "warn" for what can't be taken back or goes to production.
 */
export function approvalWarning(
  a: Pick<Approval, "tool" | "scope" | "params">,
): { warning: ApprovalWarning; tone: "warn" | "quiet" } | null {
  const traits = approvalTraits(a);
  const action = approvalAction(a);
  if (traits.includes("production")) return { warning: "production", tone: "warn" };
  if (traits.includes("external")) return { warning: "leaves", tone: "warn" };
  if (traits.includes("irreversible")) return { warning: "noUndo", tone: "warn" };
  if (action === "merge") return { warning: "revert", tone: "quiet" };
  if (traits.includes("unsent")) return { warning: "unsent", tone: "quiet" };
  return null;
}
