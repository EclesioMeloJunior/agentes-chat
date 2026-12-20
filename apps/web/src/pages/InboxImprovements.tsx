import type { Proposal } from "@agenteschat/client";
import { relativeTime, whenAt } from "@agenteschat/client/lib/format";
import { agentGrammar } from "@agenteschat/client/lib/grammar";
import { proposalTarget, proposalTitle, proposalWhy, proposerOf, reviewWords } from "@agenteschat/client/lib/proposals";
import { Button, Card, CardHeader, cx, diffLines, Icon, type IconName } from "@agenteschat/ui";
import { Link } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { AgentAvatar } from "@/components/AgentAvatar";
import {
  isReviewing,
  isText,
  ProposalAction,
  proposalEndedAt,
  proposalOutcome,
  SettingChange,
} from "@/components/ChatCards";
import type { Dir } from "@/components/NotificationParts";
import { useOrg } from "@/components/org-context";
import { ProseDiff } from "@/components/ProseDiff";

const applied = (p: Proposal) => p.status === "accepted" && !p.stale;
const mark = (p: Proposal): IconName => (applied(p) ? "check" : p.status === "undone" ? "undo" : "close");

/** How it ended and when, or how long the review has been weighing it. */
function endText(t: TFunction, locale: string, p: Proposal, outcome: string) {
  const at = proposalEndedAt(p);
  const when = isReviewing(p) || p.stale || !at ? relativeTime(t, locale, p.createdAt) : whenAt(t, locale, at);
  return `${outcome} · ${when}`;
}

/** The inbox's history rows, like decided requests. An old link from an agent's memory keeps its way back. */
export function ImprovementRows({
  list,
  dir,
  agentId,
  selected,
  onSelect,
}: {
  list: Proposal[];
  dir: Dir;
  agentId?: string;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const { org, me } = useOrg();
  const backAgent = agentId ? dir.agentById.get(agentId) : undefined;
  const agentName = (id: string) => dir.anyAgent(id)?.name ?? t("channel.unknownAgent");
  return (
    <>
      {backAgent && (
        <Link
          to="/org/$orgId/agents/$agentId/memory"
          params={{ orgId: org.id, agentId: backAgent.id }}
          className="ac-back"
        >
          <Icon name="chevronLeft" />
          {t("memory.title", agentGrammar(backAgent.name))}
        </Link>
      )}
      <nav className="ap-list__rows" aria-label={t("proposals.list")}>
        {list.map((p) => {
          const name = agentName(proposerOf(p));
          const outcome = proposalOutcome(t, p, me.user.id);
          return (
            <Button
              variant="bare"
              key={p.id}
              className={cx("ap-li ac-mediarow ac-mediarow--row", p.id === selected && "is-selected")}
              aria-current={p.id === selected || undefined}
              onClick={() => onSelect(p.id)}
            >
              <span className="ac-mediarow__face">
                <AgentAvatar agentId={proposerOf(p)} size="sm" name={name} state="idle" />
              </span>
              <span className="ac-mediarow__head">
                <span className="ap-li__line">
                  <b>{proposalTitle(t, p, org, agentName)}</b>
                </span>
              </span>
              <span className="ac-mediarow__end">
                {!isReviewing(p) && (
                  <span
                    className={cx("ap-li__state", applied(p) && "ap-li__state--applied")}
                    role="img"
                    aria-label={outcome}
                    title={outcome}
                  >
                    <Icon name={mark(p)} size={16} />
                  </span>
                )}
              </span>
              <span className="ac-mediarow__body">
                <span className="ap-li__meta">
                  <span className="ap-li__where">{name}</span>
                  <span className="ap-li__when">{endText(t, i18n.language, p, outcome)}</span>
                </span>
              </span>
            </Button>
          );
        })}
      </nav>
    </>
  );
}

/** The review, its evidence and the actual change. Actions use the same permissions as the chat card (ADR 0219). */
export function ImprovementRead({ p, dir }: { p: Proposal; dir: Dir }) {
  const { t, i18n } = useTranslation();
  const { org, me } = useOrg();
  const agentName = (id: string) => dir.anyAgent(id)?.name ?? t("channel.unknownAgent");
  const target = proposalTarget(t, p, agentName, org);
  const outcome = proposalOutcome(t, p, me.user.id);
  const tt = t as unknown as (key: string, options: Record<string, string>) => string;
  const whereOf = (e: Proposal["evidence"][number]) =>
    e.type ? tt(`proposals.evidence.${e.type}`, { defaultValue: e.where }) : e.where;

  return (
    <article className="ap-review__body" aria-labelledby="prop-title">
      <div>
        <p className="ib-read__who">
          {[agentName(proposerOf(p)), target, relativeTime(t, i18n.language, p.createdAt)].join(" · ")}
        </p>
        <h2 id="prop-title" className="ib-read__title">
          {proposalTitle(t, p, org, agentName)}
        </h2>
      </div>
      <Card className={cx("ap-outcome", applied(p) && "ap-outcome--done")}>
        <CardHeader
          icon={isReviewing(p) ? "waiting" : mark(p)}
          title={p.stale || isReviewing(p) ? outcome : endText(t, i18n.language, p, outcome)}
          subtitle={
            p.stale
              ? t(isText(p) ? "proposals.staleNote" : "proposals.staleNoteAgent")
              : (reviewWords(t, p) ?? undefined)
          }
          action={<ProposalAction p={p} />}
        />
      </Card>
      <Card as="section" aria-label={t("proposals.why")}>
        <CardHeader icon="message" title={t("proposals.why")} />
        <p className="ap-review__why">{proposalWhy(t, p)}</p>
        {p.evidence.length > 0 && (
          <ul className="evidence">
            {p.evidence.map((e) => (
              <li key={`${e.where}-${e.what}`} className="ac-iconline">
                <Icon name="message" size={16} />
                <span>
                  {whereOf(e)} <span className="muted">· {e.what}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card as="section" aria-label={t("proposals.changeLabel")}>
        <CardHeader icon="edit" title={t("proposals.change", { target })} />
        {!isText(p) && p.target.type !== "skill" ? (
          <SettingChange p={p} />
        ) : (
          <ProseDiff label={t("proposals.changeLabel")} lines={diffLines(p.before.split("\n"), p.after.split("\n"))} />
        )}
      </Card>
    </article>
  );
}
