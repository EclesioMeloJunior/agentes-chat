import { type Issue, type Message, useChannels, type WorkView } from "@agenteschat/client";
import { ownsAgentAs } from "@agenteschat/client/lib/agent-owner";
import { managesAgent } from "@agenteschat/client/lib/audience";
import { joinNames, upperFirst } from "@agenteschat/client/lib/format";
import { heldBack } from "@agenteschat/client/lib/issues";
import {
  handedLine,
  handedRows,
  workLine,
  workPlanProgress,
  workWaitsOnPerson,
} from "@agenteschat/client/lib/long-work";
import { can } from "@agenteschat/client/lib/permissions";
import { agentGradient, Tip, WorkLine, WorkLineAction, WorkPlan } from "@agenteschat/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type CSSProperties, type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { useApi } from "@/api/context";
import { AgentAvatar } from "@/components/AgentAvatar";
import { useChannelActions } from "@/components/channel-actions";
import { useNow } from "@/components/missions/MissionBits";
import { useOrg } from "@/components/org-context";
import { colorOf } from "@/components/Sky";
import { useDirectory } from "@/hooks/useDirectory";
import { useToast } from "@/lib/toast";

/** The line of a long work (ADR 0121) and its actions, the same under the anchor and on the card. */
function useWorkLine(work: WorkView, inUpdatesThread = false) {
  const { t, i18n } = useTranslation();
  const { org, me } = useOrg();
  const dir = useDirectory(org.id);
  const api = useApi();
  const qc = useQueryClient();
  const toast = useToast();
  const live = work.status === "live" || work.status === "queued";
  // A live work's minutes move every half minute.
  const now = new Date(useNow(live, 30_000));
  const agent = dir.agentById.get(work.agentId);
  // As `mayStopRun` decides (who asked, the agent's owner, who manages it); the server has the last word, said in a
  // toast.
  const canStop =
    managesAgent(agent) ||
    (!!agent && ownsAgentAs(agent, me.user.id, dir.rolesOf(me.user.id))) ||
    work.requestedByUserId === me.user.id;
  const stop = useMutation({
    mutationFn: (runId: string) => api.agents.cancelRun(org.id, runId),
    onError: () => toast.show(t("work.stopFailed"), "error"),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["org", org.id, "channel", work.channelId] }),
  });
  const context = {
    locale: i18n.language,
    now,
    meId: me.user.id,
    agentName: agent?.name ?? t("channel.unknownAgent"),
    nameOf: (id: string) => dir.memberById.get(id)?.name ?? null,
    agentNameOf: (id: string) => dir.anyAgent(id)?.name,
    canStop,
    inUpdatesThread,
  };
  const view = workLine(t, work, context);
  return { view, handed: () => handedLine(t, work, context), agent, stop, t };
}

/** The delegate in the hand-off's words: its face, then its name in ink (an `.ac-who`, as "helping Ada" draws it). */
function HandedWho({ agentId, talk, children }: { agentId: string; talk?: string; children?: ReactNode }) {
  const name = typeof children === "string" ? children : "";
  return (
    <span className="ac-who handed-line__who" data-handoff={talk}>
      <AgentAvatar agentId={agentId} name={name} state="idle" size="xs" />
      <b>{children}</b>
    </span>
  );
}

/**
 * Under the reply of the agent that handed work over: one line per hand-off, and two or more that failed for one
 * reason as one line ("5 agentes não terminaram: sem IA disponível · Ver"), whose Ver lists them. Their end is said
 * here alone: the helper's own report and the answer's notice give way to it (`handedReportsShown`,
 * `consultNoticeFolds`).
 */
export function HandedWorkLines({ works }: { works: readonly WorkView[] }) {
  const { t } = useTranslation();
  return handedRows(t, works).map((row) =>
    row.kind === "one" ? (
      <HandedWorkLine key={row.work.id} work={row.work} />
    ) : (
      <HandedFailedLine key={row.works[0]?.id} works={row.works} text={row.text} />
    ),
  );
}

function HandedFailedLine({ works, text }: { works: WorkView[]; text: string }) {
  const { t } = useTranslation();
  const { org } = useOrg();
  const dir = useDirectory(org.id);
  const [open, setOpen] = useState(false);
  const names = works.map((w) => dir.anyAgent(w.agentId)?.name ?? t("channel.unknownAgent"));
  return (
    <>
      <div className="handed-line" data-tone="failed" role="status">
        <Tip
          look="ac-msg__tip tm-tip"
          tip={`${text}. ${joinNames(names, t)}`}
          tabIndex={0}
          className="handed-line__text"
        >
          <span className="ac-avatar-stack handed-line__faces" aria-hidden="true">
            {works.slice(0, 3).map((w, i) => (
              <AgentAvatar key={w.id} agentId={w.agentId} name={names[i] ?? ""} state="idle" size="xs" />
            ))}
          </span>
          <span className="handed-line__group">{text}</span>
        </Tip>
        <span className="handed-line__acts">
          <WorkLineAction aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? t("work.handed.hide") : t("run.strip.see")}
          </WorkLineAction>
        </span>
      </div>
      {open && works.map((w) => <HandedWorkLine key={w.id} work={w} />)}
    </>
  );
}

/**
 * One hand-off as one line that never wraps, on the reply's text (no plate, so no edge to miss the bubble's):
 * "Passado para [face] Atlas [Trabalhando]" and its one way in, Ver, with Parar while it runs. The name gives way
 * first (an ellipsis); the whole sentence, its facts and why it failed are in its tip, on hover or a tap. The state is
 * a badge in the delegate's colour while it works, amber while it waits, green once done, red when it failed. Ver
 * opens the two agents' talk (what was handed and how it ended), or once done its result. `data-handoff` lets the bar
 * above the composer leave it out while it is on screen.
 */
export function HandedWorkLine({ work }: { work: WorkView }) {
  const { i18n } = useTranslation();
  const actions = useChannelActions();
  const { handed, agent, stop, t } = useWorkLine(work, true);
  const h = handed();
  const name = agent?.name ?? t("channel.unknownAgent");
  const talk = work.handedBy?.consultationId;
  // The report's copy is posted in the thread the work was handed from (`homeThreadId`), never a row of the timeline:
  // a jump there finds no such row. That thread opens at it, as the phone's line does.
  const seeResult = (messageId: string) => {
    if (work.homeThreadId && actions?.openThread) actions.openThread(work.homeThreadId, messageId);
    else actions?.jumpTo?.(messageId);
  };
  const result = work.status === "done" ? h.result : null;
  const see = result
    ? () => seeResult(result.messageId)
    : talk && actions?.openConsultation
      ? () => actions.openConsultation?.(talk)
      : h.result
        ? () => seeResult(h.result?.messageId as string)
        : undefined;
  const color = agent ? colorOf(agent) : undefined;
  const state = upperFirst(h.state, i18n.language);
  // "Passado para <0>Atlas</0>" in its words around the name, which a narrow line leaves out to keep the name whole.
  const [before = "", after = ""] = t("work.handed.lead", { name: "" })
    .split(/<0><\/0>/)
    .map((w) => w.trim());
  const said = [
    t("work.handed.lead", { name }).replace(/<\/?0>/g, ""),
    h.why ? `${state}: ${h.why}` : state,
    ...h.facts,
  ].join(" · ");
  return (
    <div
      className="handed-line"
      data-tone={h.tone}
      role="status"
      style={color ? ({ "--work-tone": agentGradient(color)[1] } as CSSProperties) : undefined}
    >
      <Tip look="ac-msg__tip tm-tip" tip={said} tabIndex={0} className="handed-line__text">
        <span className="handed-line__lead">
          {before && <span className="handed-line__words">{`${before} `}</span>}
          <HandedWho agentId={work.agentId} talk={talk}>
            {name}
          </HandedWho>
          {after && <span className="handed-line__words">{` ${after}`}</span>}
        </span>
        <span className="handed-line__state">{state}</span>
        {h.why && <span className="handed-line__why">{h.why}</span>}
      </Tip>
      {(see || h.stop) && (
        <span className="handed-line__acts">
          {see && <WorkLineAction onClick={see}>{t("run.strip.see")}</WorkLineAction>}
          {h.stop && (
            <WorkLineAction danger disabled={stop.isPending} onClick={() => stop.mutate(h.stop?.runId as string)}>
              {t("work.stop")}
            </WorkLineAction>
          )}
        </span>
      )}
    </div>
  );
}

/**
 * Under the agent's "Vou cuidar disso": how the work stands, its last update or what it asks, Tarefa #, Parar, Ver
 * resultado. Once its thread has replies, the thread's own line under it opens the thread (`threaded`): no second way
 * in, unless it waits on someone, who goes straight to the card in the panel. In a thread view (`inThread`) its
 * updates are the messages right under it: the line doesn't repeat the last one.
 */
export function MessageWorkLine({
  message,
  threaded,
  inThread,
}: {
  message: Message;
  threaded?: boolean;
  inThread?: boolean;
}) {
  const work = message.longWork;
  if (!work) return null;
  return <AnchorLine work={work} threaded={Boolean(threaded)} inThread={Boolean(inThread)} />;
}

function AnchorLine({ work, threaded, inThread }: { work: WorkView; threaded: boolean; inThread: boolean }) {
  const { org } = useOrg();
  const navigate = useNavigate();
  const actions = useChannelActions();
  const { view, stop, t } = useWorkLine(work, inThread);
  return (
    <WorkLine
      tone={view.tone}
      text={view.text}
      update={view.update}
      question={view.question?.text}
      actions={
        <>
          {view.threadId && (!threaded || workWaitsOnPerson(work)) && actions?.openThread && (
            <WorkLineAction
              onClick={() => actions.openThread?.(view.threadId as string, view.question?.messageId ?? undefined)}
            >
              {t("work.openThread")}
            </WorkLineAction>
          )}
          {view.task && (
            <WorkLineAction
              onClick={() =>
                void navigate({
                  to: "/org/$orgId/issues/$number",
                  params: { orgId: org.id, number: String(view.task?.number) },
                })
              }
            >
              {view.task.label}
            </WorkLineAction>
          )}
          {view.result && (
            <WorkLineAction onClick={() => actions?.jumpTo?.(view.result?.messageId as string)}>
              {view.result.label}
            </WorkLineAction>
          )}
          {view.stop && (
            <WorkLineAction danger disabled={stop.isPending} onClick={() => stop.mutate(view.stop?.runId as string)}>
              {t("work.stop")}
            </WorkLineAction>
          )}
        </>
      }
    />
  );
}

/** On a card that tracks background work: its line, the agent's plan, Abrir conversa, Parar, Mostrar para todos. */
export function IssueWorkBlock({ issue }: { issue: Issue }) {
  const work = issue.backgroundWork;
  if (!work) return null;
  return <CardBlock issue={issue} work={work} />;
}

function CardBlock({ issue, work }: { issue: Issue; work: WorkView }) {
  const { org, me } = useOrg();
  const api = useApi();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const channels = useChannels(org.id);
  const { view, stop, t } = useWorkLine(work);
  const progress = workPlanProgress(work);
  const share = useMutation({
    mutationFn: () => api.issues.share(org.id, issue.id),
    onSuccess: () => {
      toast.show(t("work.shared"));
      void qc.invalidateQueries({ queryKey: ["org", org.id, "issues"] });
    },
    onError: () => toast.show(t("work.shareFailed"), "error"),
  });
  // Only a card a DM or a private channel holds back, for who may show it (who asked, its creator, an admin).
  const held = heldBack(issue, channels.data);
  const mayShare =
    work.requestedByUserId === me.user.id ||
    (issue.createdBy.type === "person" && issue.createdBy.id === me.user.id) ||
    can(org, "manage_agents");
  const openConversation = () =>
    view.threadId
      ? void navigate({
          to: "/org/$orgId/threads/$threadId",
          params: { orgId: org.id, threadId: view.threadId },
          search: view.question?.messageId ? { m: view.question.messageId } : {},
        })
      : void navigate({
          to: "/org/$orgId/c/$channelId",
          params: { orgId: org.id, channelId: work.channelId },
          search: { m: work.anchorMessageId },
        });
  return (
    <div className="issue-work-block">
      <WorkLine
        tone={view.tone}
        text={view.text}
        update={view.update ? `${t("work.lastUpdate")}: ${view.update}` : null}
        question={view.question?.text}
        actions={
          <>
            <WorkLineAction onClick={openConversation}>{t("work.openThread")}</WorkLineAction>
            {view.stop && (
              <WorkLineAction danger disabled={stop.isPending} onClick={() => stop.mutate(view.stop?.runId as string)}>
                {t("work.stop")}
              </WorkLineAction>
            )}
            {held && mayShare && (
              <WorkLineAction disabled={share.isPending} onClick={() => share.mutate()}>
                {t("work.shareEveryone")}
              </WorkLineAction>
            )}
          </>
        }
      />
      {work.plan.length > 0 && (
        <WorkPlan
          label={t("work.plan")}
          progress={progress ? t("work.planProgress", progress) : undefined}
          items={work.plan.map((p) => ({ key: p.id, text: p.text, state: p.state }))}
        />
      )}
    </div>
  );
}
