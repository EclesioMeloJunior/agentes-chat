import type { PubSub } from "@agenteschat/adapters";
import { and, type Database, eq, schema } from "@agenteschat/db";
import { decideApproval } from "../approvals";
import type { MemoryJudging } from "../context/items";
import { ConflictError, ForbiddenError, NotFoundError } from "../errors";
import { requireChangePermission } from "../organizations";
import { surfaceOn } from "./config";
import { offeredOnSurface } from "./deliveries";
import { type SurfaceLinkRow, senderLinks } from "./links";

/**
 * An approval decided on the outside chat surface (ADR 0226): the linked person answers the request the surface
 * showed them, and no other (`offeredOnSurface`). Who may decide is `decideApproval`'s rule, as in the app: the
 * surface adds none and lifts none. The link is what says who answers; nothing else is asked of them.
 *
 * A sender linked to several accounts decides as the one account that may decide it: the request is tried as each of
 * their accounts, the one its card was shown for first, then the current one, and recorded under the first whose own
 * rights allow it. An account's rights never pass to another through the sender they share.
 */

export type SurfaceDecisionOutcome = "approved" | "refused" | "already_decided" | "expired";

/**
 * One answer for an id that names nothing, a request someone else decides, one this link was not offered with buttons
 * or would no longer be, and one whose workspace takes no change (suspended, being deleted): the surface learns none
 * of it.
 */
const gone = () => new NotFoundError("No request for this sender to decide", "surface.approval_gone");

export async function decideSurfaceApproval(
  deps: { db: Database; pubsub: PubSub; now?: () => Date; memory?: MemoryJudging },
  input: { externalId: string; approvalId: string; decision: "approve" | "refuse" },
): Promise<{ outcome: SurfaceDecisionOutcome; orgId: string; link: SurfaceLinkRow }> {
  const surface = surfaceOn();
  if (!surface) throw new NotFoundError("This sender is not linked", "surface.unlinked");
  const links = await senderLinks(deps.db, input.externalId);
  if (links.length === 0) throw new NotFoundError("This sender is not linked", "surface.unlinked");
  const { approvals, surfaceDeliveries } = schema;
  const stored = () =>
    deps.db
      .select({
        id: approvals.id,
        orgId: approvals.orgId,
        messageId: approvals.messageId,
        status: approvals.status,
      })
      .from(approvals)
      .where(eq(approvals.id, input.approvalId))
      .then(([row]) => row);
  // Its own workspace, which may not be the one any link answers in: `decideApproval` checks membership there.
  const found = await stored();
  if (!found) throw gone();
  const [shown] = found.messageId
    ? await deps.db
        .select({ linkId: surfaceDeliveries.linkId })
        .from(surfaceDeliveries)
        .where(and(eq(surfaceDeliveries.kind, "reply"), eq(surfaceDeliveries.messageId, found.messageId)))
    : [];
  const wasShown = (link: SurfaceLinkRow) => Number(link.id === shown?.linkId);
  for (const link of [...links].sort((a, b) => wasShown(b) - wasShown(a))) {
    try {
      // The app's routes refuse every change in a workspace being deleted before `decideApproval` runs; this call never
      // passes them.
      await requireChangePermission(deps.db, link.userId, found.orgId, "read");
      if (!(await offeredOnSurface(deps.db, link, found))) throw gone();
      const decided = await decideApproval(deps, link.userId, found.orgId, input.approvalId, {
        decision: input.decision,
        surface: surface.id,
      });
      return { outcome: decided.status === "approved" ? "approved" : "refused", orgId: found.orgId, link };
    } catch (error) {
      // Not this account's to decide: the sender's next one is tried with its own rights.
      if (error instanceof ForbiddenError || error instanceof NotFoundError) continue;
      // Who may decide is checked before the request's state, so only its decider gets here: a second tap, or a
      // request that ran out or was withdrawn while it waited.
      if (!(error instanceof ConflictError)) throw error;
      const now = await stored();
      if (!now || now.status === "pending") throw error;
      const settled = now.status === "approved" || now.status === "refused";
      return { outcome: settled ? "already_decided" : "expired", orgId: found.orgId, link };
    }
  }
  throw gone();
}
