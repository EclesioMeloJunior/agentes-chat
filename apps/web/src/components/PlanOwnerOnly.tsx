import { type Agent, useSetAccountPermissions } from "@agenteschat/client";
import { planKeepsOut, planOwnerOnlyText } from "@agenteschat/client/lib/audience";
import { errorText } from "@agenteschat/client/lib/errors";
import { firstName } from "@agenteschat/client/lib/format";
import { agentGrammar } from "@agenteschat/client/lib/grammar";
import { Button, Icon } from "@agenteschat/ui";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useOrg } from "@/components/org-context";
import { useDirectory } from "@/hooks/useDirectory";
import { useToast } from "@/lib/toast";
import "./agent-actions.css";

/**
 * Why an agent whose plan answers only its owner won't answer me (`planKeepsOut`), and the way out: to the plan's
 * owner or an admin, "Let everyone use it", confirmed in place (the sentence turns into what it does: it opens the
 * plan's "Answers everyone" for all its agents); to anyone else, "Ask Ana", their conversation with the plan's owner.
 * `row`: the message rows' small buttons instead of the kit's. `resend`: under my message it didn't answer, so the
 * saved line asks me to send it again. Null when its plan doesn't keep me out.
 */
export function usePlanShare(agent: Agent | undefined, { row, resend }: { row?: boolean; resend?: boolean } = {}) {
  const { t } = useTranslation();
  const { org, me } = useOrg();
  const dir = useDirectory(org.id);
  const toast = useToast();
  const navigate = useNavigate();
  const save = useSetAccountPermissions(org.id);
  const [confirming, setConfirming] = useState(false);
  const plan = planKeepsOut(agent);
  if (!agent || !plan) return null;
  const g = agentGrammar(agent.name);
  const ownerName = plan.ownerUserId ? dir.memberById.get(plan.ownerUserId)?.name : undefined;
  const owner = ownerName ? firstName(ownerName) : undefined;
  const text = planOwnerOnlyText(t, agent, (id) => dir.memberById.get(id)?.name);
  const act = (label: string, run: () => void, primary = false) =>
    row ? (
      <button
        key={label}
        type="button"
        className={primary ? "ag-rc__btn" : "ag-rc__btn ag-rc__btn--quiet"}
        disabled={save.isPending}
        onClick={run}
      >
        {label}
      </button>
    ) : (
      <Button key={label} size="sm" variant={primary ? "primary" : "ghost"} disabled={save.isPending} onClick={run}>
        {label}
      </Button>
    );
  const { accountId, ownerUserId } = plan;
  if (plan.canOpen && accountId) {
    if (!confirming) return { text, actions: act(t("audience.plan.open"), () => setConfirming(true), true) };
    const open = () =>
      save.mutate(
        { accountId, permissions: { reply: { mode: "everyone", userIds: [], roleIds: [] } } },
        {
          onSuccess: () => toast.show(t(resend ? "audience.plan.openedResend" : "audience.plan.opened", g)),
          onError: (error) => toast.show(errorText(t, error), "error"),
        },
      );
    return {
      text:
        ownerUserId === me.user.id
          ? t("audience.plan.confirmMine")
          : owner
            ? t("audience.plan.confirm", { owner })
            : t("audience.plan.confirmThis"),
      actions: [act(t("audience.plan.open"), open, true), act(t("common.cancel"), () => setConfirming(false))],
    };
  }
  if (!owner || !ownerUserId || ownerUserId === me.user.id) return { text, actions: null };
  const ask = () =>
    void navigate({ to: "/org/$orgId/dm/person/$userId", params: { orgId: org.id, userId: ownerUserId } });
  return { text, actions: act(t("audience.plan.ask", { owner }), ask, true) };
}

/** Over the composer and under my message: why it won't answer me, and the way out, as one message-card row. */
export function PlanOwnerOnlyRow({ agent, resend }: { agent: Agent; resend?: boolean }) {
  const share = usePlanShare(agent, { row: true, resend });
  if (!share) return null;
  return (
    <div className="ag-rc ac-msgcard" role="status">
      <span className="ag-rc__ic" aria-hidden="true">
        <Icon name="lock" size={16} />
      </span>
      <span className="ac-actline">
        <span className="ag-rc__tx">
          <span className="ag-rc__sentence">{share.text}</span>
        </span>
        {share.actions && <span className="ac-acts">{share.actions}</span>}
      </span>
    </div>
  );
}

/** In place of the composer in its DM, and on its profile card: why it won't answer me, and the way out. */
export function PlanOwnerOnlyNote({ agent }: { agent: Agent }) {
  const share = usePlanShare(agent);
  if (!share) return null;
  return (
    <div className="agent-owner-note" role="note">
      <span>{share.text}</span>
      {share.actions}
    </div>
  );
}
