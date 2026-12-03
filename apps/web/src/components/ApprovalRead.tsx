import {
  type Agent,
  type Approval,
  type Member,
  useApprovals,
  useApprovalsDeciding,
  useChannels,
} from "@agenteschat/client";
import { approvalLine } from "@agenteschat/client/lib/approval-card";
import { aheadPhase } from "@agenteschat/client/lib/approval-kind";
import { approvalOriginShort, approvalWords } from "@agenteschat/client/lib/approval-origin";
import {
  aheadEndLine,
  approvalWaitsFor,
  decisionOutcome,
  requesterDecidesLine,
} from "@agenteschat/client/lib/approval-words";
import { changesWhenAsks } from "@agenteschat/client/lib/approvals-level";
import { nextLabel, upperFirst, whenAt } from "@agenteschat/client/lib/format";
import { Button, Icon, Locked } from "@agenteschat/ui";
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { ApprovalChange, useApprovalGlance, useOwnerName } from "@/components/ApprovalAsk";
import { AheadLine, ApproveAlways, CancelAhead } from "@/components/ApprovalItem";
import { WhenAsksLink } from "@/components/ApprovalsLevelDialog";
import { EmailLetter } from "@/components/EmailLetter";
import { useOrg } from "@/components/org-context";
import { RequestMore, useExpired } from "@/components/RequestCard";
import { TYPED_VALUES } from "@/i18n";
import { inlineWords } from "@/lib/markdown";
import { ApproveButton, ConnectorMark, ExactAction, HeldLine, prLink, RefuseBox } from "@/pages/ApprovalsPage";
import "./request-card.css";

/**
 * A request open in the inbox (ADR 0273), in the read every inbox item has: who asks and where, the action with its
 * object as the title, where it acts (and a link to it), the one warning, the agent's why, then the whole text it will
 * write (or the email as it goes out), its details folded, "Next time", and the decision held at the pane's foot.
 * No countdown: when it runs out is in its details. Decided, the same read says who decided and when in the decision's place.
 */
export function ApprovalRead({
  approval: row,
  agent,
  members,
}: {
  approval: Approval;
  agent: Agent | undefined;
  members: Map<string, Member>;
}) {
  const { t, i18n } = useTranslation();
  const { org, me } = useOrg();
  const deciding = useApprovalsDeciding(org.id, [row.id]);
  const known = useApprovals(org.id).data;
  const channel = useChannels(org.id).data?.find((c) => c.id === row.channelId);
  const expired = useExpired(row.status === "pending" ? row.expiresAt : null);
  const approval: Approval = expired && row.status === "pending" ? { ...row, status: "expired" } : row;
  const pending = approval.status === "pending";
  const [refusing, setRefusing] = useState(false);
  const [open, setOpen] = useState(false);
  const glance = useApprovalGlance(approval);
  const why = approvalWords(approval);
  const origin = approvalOriginShort(approval);
  const requester = requesterDecidesLine(t, approval);
  const link = prLink(approval);
  const waitsOn = approvalLine([approval], known).get(approval.id)?.waitsOn;
  const tt = t as unknown as (key: string, options?: Record<string, unknown>) => string;
  const name = agent?.name ?? t("channel.unknownAgent");
  const waits = approvalWaitsFor(approval, useOwnerName(approval, agent, members));
  const ahead = aheadPhase(approval);
  // No one decided one that ran out: it expired at its deadline (one approved ahead, at its time).
  const ended =
    approval.decidedAt ??
    (approval.status !== "expired" ? null : ahead === "lapsed" ? approval.runAt : approval.expiresAt);
  // One approved ahead says when it runs or ran, or that it didn't in time, under how it ended.
  const aheadNote =
    ahead === "scheduled" && approval.runAt
      ? t("approval.ahead.scheduled", { when: nextLabel(i18n.language, approval.runAt) })
      : ahead === "ran" && approval.executedAt
        ? t("approval.ahead.ran", { when: whenAt(t, i18n.language, approval.executedAt) })
        : aheadEndLine(t, approval);
  return (
    <div className="rqp">
      <p className="ib-read__who">
        <Trans
          i18nKey={approval.canDecide ? "approval.asksYou" : "approval.asksAny"}
          values={{ name }}
          components={{ b: <b /> }}
          {...TYPED_VALUES}
        />
        {channel ? ` · #${channel.name}` : ""}
        {` · ${whenAt(t, i18n.language, approval.createdAt)}`}
      </p>
      <h1 className="ib-read__title">{glance.title}</h1>
      <p className="rqp__target">
        <span className="rqp__logo">
          <ConnectorMark approval={approval} />
        </span>
        {glance.where && <span>{glance.where}</span>}
        {link && (
          <a className="rqp__open" href={link} target="_blank" rel="noreferrer">
            {t("approval.openIn", { service: "GitHub" })}
          </a>
        )}
      </p>
      {pending && glance.warning && (
        <p className="rq__warning rqp__warning ac-iconline" data-tone={glance.warning.tone}>
          <Icon name={glance.warning.icon} size={14} />
          <span>{glance.warning.text}</span>
        </p>
      )}
      {why && <p className="ib-read__say">{inlineWords(why, "rqp")}</p>}
      <AheadLine approval={approval} className="rqp__ahead" />
      {approval.email ? (
        <section className="rqp__sec">
          <EmailLetter email={approval.email} full />
        </section>
      ) : glance.change ? (
        <section className="rqp__sec">
          <ApprovalChange change={glance.change} />
        </section>
      ) : null}
      <section className="rqp__sec rqp__sec--rows">
        <RequestMore open={open} onClick={() => setOpen((o) => !o)}>
          {t("approval.requestDetails")}
        </RequestMore>
        {open && (
          <div className="rqp__details">
            <ExactAction approval={approval} without={glance.change?.key} />
            {origin && <p className="rq__origin">{tt(origin.key, origin.values)}</p>}
            {requester && <p className="rq__origin">{requester}</p>}
            {pending && (
              <p className="rq__origin">
                {t("approval.validUntil", { when: whenAt(t, i18n.language, approval.expiresAt) })}
              </p>
            )}
            {!pending && approval.reason && (
              <p className="rq__origin">{t("approval.reasonLine", { reason: approval.reason })}</p>
            )}
          </div>
        )}
        {pending && approval.canDecide && agent && changesWhenAsks(agent, approval) && (
          <div className="rqp__next">
            <WhenAsksLink approval={approval} agent={agent} />
          </div>
        )}
      </section>
      <div className="rqp__dock">
        {pending ? (
          approval.canDecide ? (
            <Locked when={deciding}>
              {refusing ? (
                <RefuseBox approval={approval} agent={agent} onCancel={() => setRefusing(false)} />
              ) : (
                <div className="rqp__acts">
                  <ApproveButton approval={approval} />
                  <Button size="sm" onClick={() => setRefusing(true)}>
                    {t("approval.refuse")}
                  </Button>
                  <ApproveAlways approval={approval} agent={agent} />
                </div>
              )}
            </Locked>
          ) : (
            // A line of its own: it starts as a sentence does ("Esperando João").
            <p className="rqp__note">
              {waits ? upperFirst(t("ask.waitingFor", { name: waits }), i18n.language) : t("approval.waitingAdmin")}
            </p>
          )
        ) : (
          <p className="rqp__outcome">
            <span>{decisionOutcome(t, approval, me.user.id, (id) => members.get(id)?.name)}</span>
            {waitsOn ? (
              <HeldLine approval={approval} waitsOn={waitsOn} />
            ) : (
              aheadNote && <small className="rqp__outcome-note">{aheadNote}</small>
            )}
            {ahead === "scheduled" && approval.canCancel && <CancelAhead id={approval.id} />}
            {ended && <time>{whenAt(t, i18n.language, ended)}</time>}
          </p>
        )}
      </div>
    </div>
  );
}
