import {
  type AgentQuestion,
  type Approval,
  type FileConversation,
  type ThreadInfo,
  useApi,
  useApproval,
  useApprovals,
  useCardApprovals,
  useDecideApproval,
  useDecideApprovals,
  usePrefetchConversation,
} from "@agenteschat/client";
import { questionWaitsOn } from "@agenteschat/client/lib/agent-questions";
import {
  threadWorkState,
  threadWorkTone,
  threadWorkWord,
  WORK_TICK_MS,
  workTime,
} from "@agenteschat/client/lib/agent-work";
import {
  approvalCardItems,
  approvalLine,
  approvalRuns,
  approveAllScope,
  approveAlwaysAlso,
  approveAlwaysOn,
  asOfNow,
  itemOwnWords,
  type LinePlace,
  runKeys,
} from "@agenteschat/client/lib/approval-card";
import { aheadPhase, approvalEndedAt } from "@agenteschat/client/lib/approval-kind";
import { approvalWhy, approvalWords } from "@agenteschat/client/lib/approval-origin";
import { approvalChange } from "@agenteschat/client/lib/approval-review";
import {
  alwaysRoutineName,
  approvalAskLine,
  approvalGroupWaitsFor,
  approvalWaitsFor,
  decisionOutcome,
} from "@agenteschat/client/lib/approval-words";
import { joinNames, nextLabel, whenAt } from "@agenteschat/client/lib/format";
import { agentGrammar } from "@agenteschat/client/lib/grammar";
import { MAX_MESSAGE_LENGTH } from "@agenteschat/client/lib/message-length";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import {
  Button,
  Count,
  Disclosure,
  Icon,
  LineIcon,
  MESSAGE_CARD_X,
  PressScale,
  Text,
  TOUCH,
  useReducedMotion,
  useToast,
} from "@/ui";
import { router } from "@/ui/navigation";
import { ApprovalDecision, useApprovalEntries } from "../approvals/ApprovalDecision";
import { approvalAction, approvalRisk, approveAlwaysToast } from "../approvals/logic";
import {
  ApprovalAheadLine,
  ApprovalChangePreview,
  ApprovalMark,
  ApprovalPreview,
  ApprovalWarningLine,
  approvalHeadline,
  approvalTitleText,
  HeldLine,
  hasApprovalPreview,
  useApprovalWhere,
  useApproveNow,
  useCancelAhead,
  useRefuseApproval,
} from "../approvals/parts";
import { chatHref } from "../links/logic";
import { Face } from "../shared/Face";
import { useColors, useNow, useOrgId, useWhen } from "../shared/hooks";
import { agentLook, genderOf } from "../shared/logic";
import { approvalOwnerOf, ownerNameIn } from "../shared/owner";
import { PromptForm } from "../shared/PromptForm";
import { successHaptic, tapHaptic, useSurface } from "../shared/parts";
import { useSheet } from "../shared/SheetHost";
import { type AskAnswer, AskCard, AskFoot, AskResult, useAskStore, WHERE_MARK, WhereLine } from "./asks";
import { markName, parseInline, threadFaces } from "./logic";
import { useMessageCardCorners } from "./look";
import { Spans } from "./MessageSpans";
import { useRowDirectory, useRowMeId, useRowRoles } from "./row-data";
import { WaitMark } from "./WaitMark";

/**
 * The cards inside a message: the approval it asks for, an agent's question and a change
 * it proposes (each the request card, `asks.tsx`), and the link to its thread. Its tools are `ToolCalls.tsx`.
 */

// ── Approval ─────────────────────────────────────────────────────────────────

/**
 * An approval in the conversation: the request card (`ApprovalAsk`), waiting or decided (the same card then says
 * how it ended where its buttons were). Requests the agent asked later in this conversation join its card
 * (`messageId`): then one card lists them all (`ApprovalGroupAsk`).
 */
export function ApprovalInline({ approvalId, messageId }: { approvalId: string; messageId: string }) {
  const orgId = useOrgId();
  const approval = useApproval(orgId, approvalId);
  const approvals = useApprovals(orgId);
  // Older than the list reaches: its card's requests by the card (the list holds everything newer than the first).
  const card = useCardApprovals(
    orgId,
    messageId,
    approvals.isSuccess && !approvals.data.some((x) => x.id === approvalId),
  );
  const a = approval.data;
  if (!a) return null;
  const items = approvalCardItems([...(approvals.data ?? []), ...(card.data ?? [])], messageId, a).map((x) =>
    asOfNow(x),
  );
  if (items.length > 1) return <ApprovalGroupAsk items={items} />;
  return <ApprovalAsk approval={a} />;
}

/** Approvals whose burst already played: a pill scrolling back into view, or remounted, stays quiet. */
const celebrated = new Set<string>();
/** How fresh a decision still bursts: the card turning into the pill, not an old one loading. */
const CELEBRATE_MS = 10_000;

/** The agent's color when I approved this one just now and it hasn't burst yet; null otherwise. */
function celebrationFor(a: Approval, meId: string | null, color: string): string | null {
  if (a.status !== "approved" || !meId || a.decidedByUserId !== meId || !a.decidedAt) return null;
  if (celebrated.has(a.id) || Date.now() - new Date(a.decidedAt).getTime() > CELEBRATE_MS) return null;
  celebrated.add(a.id);
  return color;
}

/**
 * How one request ended, for its card's result line: who decided ("Approved by you") and when (the card's one time
 * once decided: the message's own leaves it; an expired one by its deadline, as the web dates it), in its state's
 * color; when it goes out if approved ahead and the reason under it, and "Cancel" while one approved ahead can still be
 * withdrawn. Null while it waits.
 */
function useApprovalAnswer(a: Approval): AskAnswer | null {
  const { t, i18n } = useTranslation();
  const meId = useRowMeId();
  const dir = useRowDirectory();
  const when = useWhen();
  const cancelAhead = useCancelAhead();
  const known = useApprovals(useOrgId()).data;
  // Approved by me a moment ago (the card answered on screen): the check bursts once in the agent's tones.
  const celebrate = useRef<string | null>(null);
  if (a.status === "pending") return null;
  // Approved and waiting for a request asked before it: what for, and what moves it (`HeldLine`).
  const waitsOn = approvalLine([a], known).get(a.id)?.waitsOn;
  celebrate.current ??= celebrationFor(a, meId, agentLook(dir.anyAgent(a.agentId)).color);
  const scheduled = aheadPhase(a) === "scheduled" && a.runAt;
  const lines = [
    scheduled ? t("approval.ahead.scheduled", { when: nextLabel(i18n.language, scheduled) }) : null,
    a.reason ? t("approval.reasonLine", { reason: a.reason }) : null,
  ].filter((x): x is string => Boolean(x));
  const endedAt = approvalEndedAt(a);
  return {
    done: a.status === "approved",
    refused: a.status === "refused",
    words: decisionOutcome(t, a, meId, (id) => dir.memberById.get(id)?.name),
    celebrate: celebrate.current,
    time: endedAt ? when.short(endedAt) : undefined,
    note: lines.join("\n") || null,
    actions: waitsOn ? (
      <HeldLine approval={a} waitsOn={waitsOn} />
    ) : scheduled && a.canCancel ? (
      <Button
        variant="ghost"
        size="card"
        label={t("approval.ahead.cancel")}
        loading={cancelAhead.pending}
        onPress={() => cancelAhead.cancel(a.id)}
      />
    ) : null,
  };
}

/**
 * Several requests of one agent in one conversation on one card, with no kind line, as the card of one (each request's
 * title says what it asks). Waiting requests of one kind in a row fold into one run (`approvalRuns`: "3 requests from
 * Ada to Run sql") with "Approve all", "Always approve" where its kind offers it and "Refuse all", unfolding into
 * each; a card that is one run is that run, its buttons in the strip. Otherwise each request is a block across the
 * card's width with its own buttons under its words while it waits, its title and how it ended once decided
 * (`ApprovalGroupItem`), then "Approve all" / "Refuse all" over the ones listed now (held when any is high risk); no
 * deadline counts down on it. Someone who may decide only some reads that "Approve all" covers only those. One time on
 * the card at any moment (`dated`): while anything waits, when it was asked, on the top line, a decided request's
 * result line saying no time; once every request ended with a time of its own, each result line says it, as the card
 * of one's does, and the asked time leaves (`ended="dated"`). When to ask, for its agent, is on each request's screen
 * ("See the whole request"), never on the card.
 */
function ApprovalGroupAsk({ items }: { items: Approval[] }) {
  const { t } = useTranslation();
  const orgId = useOrgId();
  const dir = useRowDirectory();
  const roles = useRowRoles();
  const c = useColors();
  const toast = useToast();
  const asks = useAskStore();
  const one = useDecideApproval(orgId);
  const all = useDecideApprovals(orgId);
  const known = useApprovals(orgId).data;
  // Which runs are unfolded, by `runKeys`: one stays open while its requests are decided, the card reshaping or not.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const first = items[0];
  if (!first) return null;
  const name = dir.agentById.get(first.agentId)?.name ?? "";
  const g = genderOf(name);
  const waiting = items.filter((a) => a.status === "pending");
  // Every request ended with a time of its own (an expired one by its deadline): each result line says it, and the
  // asked time leaves the top line. Until then the asked time is the card's one time, and no result line says one
  // (a request that ended with none keeps it so too: a card always says when, once).
  const dated = waiting.length === 0 && items.every((a) => approvalEndedAt(a) !== null);
  const { ids, waiting: count, blocked } = approveAllScope(items);
  // The owner it was asked under, else its agent's: a person, or a role by its name (ADR 0085, addendum of 2026-11-21).
  const ownerOf = approvalOwnerOf(first, dir.agentById.get(first.agentId));
  const owner = approvalGroupWaitsFor(items, ownerNameIn(ownerOf, dir.memberById, roles));
  const leadItem = waiting[0] ?? first;
  const always = approveAlwaysOn(items);
  const runs = approvalRuns(items);
  const keys = runKeys(runs);
  const line = approvalLine(items, known);
  const [only] = runs;
  const single = runs.length === 1 && only && only.length > 1 ? only : null;
  const busy = one.isPending || all.isPending;
  const failed = () => toast({ title: t("mobile.app.failed"), icon: "x" });
  const settle = (list: string[]) => {
    for (const id of list) asks?.settle(id);
  };
  const decideMany = (list: string[], decision: "approve" | "refuse") =>
    all.mutate(
      { ids: list, decision },
      {
        onSuccess: () => {
          settle(list);
          if (decision === "approve") {
            successHaptic();
            toast({
              title: t("mobile.approval.approved"),
              subtitle: t(`mobile.approval.approvedSub${g}`, { name }),
              agentId: first.agentId,
            });
          }
        },
        onError: failed,
      },
    );
  const approveOne = (a: Approval) =>
    one.mutate({ id: a.id, decision: "approve" }, { onSuccess: () => asks?.settle(a.id), onError: failed });
  // "Aprovar sempre" approves the like ones waiting beside it too (`approveAlwaysAlso`).
  const approveAlways = (a: Approval) =>
    one.mutate(
      { id: a.id, decision: "approve", always: true },
      {
        onSuccess: () => {
          asks?.settle(a.id);
          const also = approveAlwaysAlso(items, a);
          if (also.length) all.mutate({ ids: also, decision: "approve" }, { onSuccess: () => settle(also) });
          toast({ ...approveAlwaysToast(t, name, alwaysRoutineName(t, a)), agentId: a.agentId });
        },
        onError: failed,
      },
    );
  const toggle = (id = "") => {
    setOpened((o) => {
      const next = new Set(o);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  const head = (run: Approval[]) =>
    t("approval.run.head", { count: run.length, name, what: run[0] ? approvalTitleText(t, run[0]) : "" });
  const item = (a: Approval, inRun: boolean, divider: boolean) => (
    <ApprovalGroupItem
      key={a.id}
      divider={divider}
      approval={a}
      lead={leadItem}
      name={name}
      always={!inRun && always.has(a.id)}
      place={line.get(a.id)}
      timed={dated}
      busy={busy}
      onApprove={() => approveOne(a)}
      onAlways={() => approveAlways(a)}
    />
  );
  // A run's or the card's decision, in one row: on a run, its ⋯ with "Aprovar sempre" on its first request that offers
  // it, and "Mudar quando perguntar".
  const decide = (list: Approval[], label: string, run: boolean) => (
    <GroupDecision
      list={list}
      label={label}
      menu={run}
      always={always}
      name={name}
      busy={busy}
      onDecide={decideMany}
      onAlways={approveAlways}
    />
  );
  // A lone request, or a run of one kind among others: its head and "See each one" over its own buttons (never beside
  // them), then each of its requests while unfolded.
  const runBlock = (run: Approval[], i: number) => {
    const [lead] = run;
    if (!lead) return null;
    if (run.length < 2) return item(lead, false, true);
    const key = keys[i] ?? lead.id;
    const open = opened.has(key);
    return (
      <View key={key} style={[styles.item, styles.divided, { borderTopColor: c.line2 }]}>
        <View>
          <Text variant="subhead" tone="ink" style={styles.bold}>
            {head(run)}
          </Text>
          <Pressable
            onPress={() => {
              tapHaptic();
              toggle(key);
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            // An 18-point line: the slop gives "Show" the 44 a finger needs.
            hitSlop={{ top: 13, bottom: 13, left: 6, right: 6 }}
            style={({ pressed }) => [styles.runMore, pressed && styles.pressed]}
          >
            <Text variant="footnote" tone="ink2" style={styles.bold}>
              {t("approval.run.show")}
            </Text>
            <View style={open ? styles.flip : undefined}>
              <Icon name="chev" size={13} color={c.muted} />
            </View>
          </Pressable>
        </View>
        {decide(run, t("approval.run.approve"), true)}
        {open ? <View style={styles.nested}>{run.map((a) => item(a, true, true))}</View> : null}
      </View>
    );
  };
  const partial =
    blocked > 0 && ids.length > 0 ? (
      <Text variant="footnote" tone="muted">
        {t("approval.all.partial", { mine: ids.length, count, who: owner ?? t("approval.all.partialAdmin") })}
      </Text>
    ) : null;
  // The card's own decision only over two or more: with one left, its own buttons are the decision.
  const decidesAll = approveAllScope(single ?? items).ids.length > 1;
  return (
    <AskCard
      id={first.id}
      kind="approval"
      // No kind line: each request's title says what it asks, as on the card of one (`ApprovalAsk`).
      headless
      agentId={first.agentId}
      waitsFor={ids.length > 0 ? "you" : owner ? t("ask.waitingFor", { name: owner }) : null}
      // Every request decided: the same card, each item saying how it ended (and when, once `dated`), and no foot.
      ended={waiting.length === 0 && (dated ? "dated" : true)}
      lead={approvalWhy(leadItem) ?? approvalAskLine(t, ids.length > 0, waiting.length || items.length)}
      // No mark beside a run or a request: each request names the service it goes through on its own line of where it
      // acts (`ApprovalGroupItem`).
      well={
        single
          ? {
              title: head(single),
              more: {
                label: t("approval.run.show"),
                content: <View style={styles.nested}>{single.map((a) => item(a, true, true))}</View>,
                open: opened.has(keys[0] ?? ""),
                onToggle: () => toggle(keys[0]),
              },
            }
          : undefined
      }
      body={
        single ? (
          partial
        ) : (
          <>
            <View style={styles.items}>{runs.map(runBlock)}</View>
            {/* From the card's edge, as its words: the blocks above reach past it for their hairlines. */}
            {partial}
          </>
        )
      }
      foot={
        decidesAll ? (
          <AskFoot>
            {single ? decide(single, t("approval.run.approve"), true) : decide(items, t("approval.all.approve"), false)}
          </AskFoot>
        ) : undefined
      }
    />
  );
}

/**
 * A run's or a shared card's decision over what waits on me (two or more, `approveAllScope`): "Recusar todos", then
 * "Aprovar todos" (held when any is high risk), and on a run (`menu`) its ⋯: "Aprovar sempre" on its first request
 * that offers it, which I may decide, and "Mudar quando perguntar".
 */
function GroupDecision({
  list,
  label,
  menu,
  always,
  name,
  busy,
  onDecide,
  onAlways,
}: {
  list: Approval[];
  label: string;
  menu: boolean;
  always: Set<string>;
  name: string;
  busy: boolean;
  onDecide: (ids: string[], decision: "approve" | "refuse") => void;
  onAlways: (a: Approval) => void;
}) {
  const { t } = useTranslation();
  const lead = menu ? list.find((a) => always.has(a.id) && a.canDecide) : undefined;
  const decider = menu ? (lead ?? list.find((a) => a.status === "pending" && a.canDecide)) : undefined;
  const more = useApprovalEntries(decider, name, lead ? () => onAlways(lead) : null);
  const scope = approveAllScope(list).ids;
  if (scope.length < 2) return null;
  return (
    <ApprovalDecision
      high={list.some((a) => scope.includes(a.id) && approvalRisk(a) === "high")}
      label={label}
      refuseLabel={t("approval.all.refuse")}
      onApprove={() => onDecide(scope, "approve")}
      onRefuse={() => onDecide(scope, "refuse")}
      disabled={busy}
      more={more}
      moreTitle={label}
    />
  );
}

/**
 * One request on a shared card, a block across the card's whole width from its edge (no mark beside it, and never a
 * column beside its buttons, which squeezed its words to a letter or two a line): its title, as the card of one request
 * words it; where it acts as that card says it (`useApprovalWhere`: only for a connector, its mark at the text's size
 * and the place in words, never the values it runs with); its own why and origin where they differ from the card's
 * lead; when it runs, when approved ahead. Its words open its screen ("See the whole request", with when to ask for
 * its agent); its own buttons stand under them while it waits ("Always approve" on the first of its kind). Decided, it
 * folds as the card of one request does (`useApprovalAnswer`): its title and one line of how it ended in that state's
 * color, with when only once that is the card's one time (`timed`), then what can still be done about it.
 */
function ApprovalGroupItem({
  divider,
  approval: a,
  lead,
  name,
  always,
  place,
  timed,
  busy,
  onApprove,
  onAlways,
}: {
  /** A hairline above it: every item but the card's first. */
  divider: boolean;
  approval: Approval;
  lead: Approval;
  name: string;
  always: boolean;
  /** Where it stands on the card: an approved one runs after what the agent asked before it (`approvalLine`). */
  place: LinePlace | undefined;
  /**
   * Decided, its result line says when it ended: only once every request on the card ended with a time of its own.
   * Until then the card's top line says when it was asked, its one time.
   */
  timed: boolean;
  busy: boolean;
  onApprove: () => void;
  onAlways: () => void;
}) {
  const { t, i18n } = useTranslation();
  const c = useColors();
  const reduced = useReducedMotion();
  const tt = t as unknown as (key: string, options?: Record<string, unknown>) => string;
  // The card of one request's title and where (only what the title doesn't say), from the same helpers.
  const title = approvalHeadline(t, a, i18n.language);
  const where = useApprovalWhere(a, title);
  const answer = useApprovalAnswer(a);
  const own = itemOwnWords(a, lead);
  // "Recusar" asks once, in the system's alert, as the card of one request does.
  const { refuse, pending: refusing } = useRefuseApproval(a);
  const more = useApprovalEntries(a, name, always ? onAlways : null);
  if (answer) {
    // Replaced by the agent's newer request for the same action (on the card under it), its title quiet too.
    const replaced = a.status === "canceled" && Boolean(a.supersededById);
    // Approved, but a request asked before it was refused or ran out: it never ran.
    const notRun = !place?.waitsOn && a.result?.notRunAfter ? t("approval.line.notRun") : null;
    // When it ended only as the card's one time (`timed`).
    const said = timed ? answer : { ...answer, time: undefined };
    return (
      <View style={[styles.item, divider && [styles.divided, { borderTopColor: c.line2 }], styles.itemDone]}>
        <Text variant="subhead" tone={replaced ? "muted" : "ink"} style={replaced ? undefined : styles.bold}>
          {title}
        </Text>
        {/* Decided while the card shows: how it ended fades in under its title. */}
        <Animated.View entering={reduced ? undefined : FadeIn.duration(160)}>
          <AskResult answer={notRun ? { ...said, note: [notRun, said.note].filter(Boolean).join("\n") } : said} />
        </Animated.View>
      </View>
    );
  }
  return (
    <View style={[styles.item, divider && [styles.divided, { borderTopColor: c.line2 }]]}>
      {/* Its words across the card's whole width, read whole (code drawn as code); a tap opens its screen. */}
      <Pressable
        onPress={() => router.push(`/approval/${a.id}`)}
        accessibilityRole="button"
        accessibilityHint={t("approval.seeRequest")}
        style={({ pressed }) => [styles.itemWords, pressed && styles.pressed]}
      >
        {/* The chevron after the title, on its first line: it opens a screen. */}
        <View style={styles.itemTitle}>
          <Text variant="subhead" tone="ink" style={[styles.bold, styles.shrink]}>
            {title}
          </Text>
          <LineIcon variant="subhead" name="right" size={13} color={c.faint} />
        </View>
        {where.card ? (
          <WhereLine
            where={where.card}
            mark={where.marked ? <ApprovalMark approval={a} size={WHERE_MARK} bare /> : null}
          />
        ) : null}
        {own.why ? (
          <Text variant="footnote" tone="ink2">
            <Spans inline={parseInline(own.why)} />
          </Text>
        ) : null}
        {own.origin ? (
          <Text variant="footnote" tone="muted">
            {tt(own.origin.key, own.origin.values)}
          </Text>
        ) : null}
        <ApprovalAheadLine approval={a} />
      </Pressable>
      {/* Its own decision under its words, never beside them. */}
      {a.canDecide ? (
        <ApprovalDecision
          high={approvalRisk(a) === "high"}
          label={approvalRisk(a) === "high" ? t("mobile.approval.hold") : t("mobile.approval.approve")}
          refuseLabel={t("mobile.approval.refuse")}
          onApprove={onApprove}
          onRefuse={refuse}
          disabled={busy || refusing}
          more={more}
          moreTitle={title}
        />
      ) : null}
    </View>
  );
}

/**
 * An approval in the conversation, as the request card in the order it is read (ADR 0273), with no kind line: its top
 * line only who asks (where the look names it on the card), who else decides and when it was asked; the action as the
 * title; where it acts, only for a connector and only what the title doesn't say (after its mark at the text's size);
 * the agent's why in three lines; its one warning when it has one; what will change (the text it writes, as the app
 * draws messages, or the email as it goes); "See the whole request ›" pushing the request's screen, where when to ask
 * for its agent is changed; then "Approve" (held for a second when the risk is high) beside "Refuse". No deadline counts
 * down on it. Who can't decide reads who it waits for. Decided, what it does stays (the title, where, what changes and
 * "See the whole request ›") and how it ended takes the buttons' place, in that state's color, with when: the card's
 * one time then.
 */
function ApprovalAsk({ approval: a }: { approval: Approval }) {
  const { t, i18n } = useTranslation();
  const dir = useRowDirectory();
  const roles = useRowRoles();
  const asks = useAskStore();
  // The owner it was asked under, else its agent's: a person, or a role by its name (ADR 0085, addendum of 2026-11-21).
  const owner = approvalWaitsFor(
    a,
    ownerNameIn(approvalOwnerOf(a, dir.agentById.get(a.agentId)), dir.memberById, roles),
  );
  // The same approving as Atividade's card: the haptic, the toast saying what follows; refusing asks once, in the
  // system's alert, with the reason optional.
  const { approve, pending, high } = useApproveNow(a, () => asks?.settle(a.id));
  const agentName = dir.agentById.get(a.agentId)?.name ?? "";
  const { refuse, pending: refusing } = useRefuseApproval(a, () => asks?.settle(a.id));
  const more = useApprovalEntries(a, agentName, () => approve(true));
  const answer = useApprovalAnswer(a);
  const title = approvalHeadline(t, a, i18n.language);
  const where = useApprovalWhere(a, title);
  const decided = Boolean(answer);
  const change = approvalChange(a);
  // What it changes: the text it writes, else an email or a message as it goes; once decided it stays, so what was
  // approved is still there to read.
  const preview = change ? (
    <ApprovalChangePreview change={change} />
  ) : hasApprovalPreview(a) ? (
    <ApprovalPreview approval={a} />
  ) : undefined;
  // Nothing at the foot for who can't decide when its top line says who it waits for.
  const footShown = a.canDecide || !owner;
  return (
    <AskCard
      id={a.id}
      kind="approval"
      // No kind line: the title says what it asks.
      headless
      agentId={a.agentId}
      waitsFor={a.canDecide ? "you" : owner ? t("ask.waitingFor", { name: owner }) : null}
      answer={answer}
      // The action as its title; where it acts only for a connector and only when the title doesn't say it, after its
      // mark at the text's size, or with its name when it has no mark of its own (never a monogram on a tile). The app's
      // own tools and a mailbox: no "where", no mark.
      heading={{
        title,
        where: where.card,
        mark: where.marked ? <ApprovalMark approval={a} size={WHERE_MARK} bare /> : null,
      }}
      // The agent's why only (its marks kept: code drawn as code), never a generic line under the head.
      lead={decided ? "" : (approvalWords(a) ?? "")}
      notice={<ApprovalWarningLine approval={a} />}
      preview={preview}
      body={!decided && aheadPhase(a) === "asking" && a.runAt ? <ApprovalAheadLine approval={a} /> : undefined}
      see={{ label: t("approval.seeRequest"), onPress: () => router.push(`/approval/${a.id}`) }}
      foot={
        footShown ? (
          <AskFoot>
            {a.canDecide ? (
              // "Refuse" and "Approve", the same two words in the same order as everywhere the request shows, and the
              // ⋯ with "Always approve" where the request offers it and "Change when it asks", as on the web's card: a
              // person who wants the agent to stop asking finds it here, not behind the request's screen.
              <ApprovalDecision
                high={high}
                label={
                  high
                    ? t("mobile.approval.hold")
                    : approvalAction(a) === "draft"
                      ? t("approval.approve.draft")
                      : t("mobile.approval.approve")
                }
                refuseLabel={t("mobile.approval.refuse")}
                onApprove={() => approve()}
                onRefuse={refuse}
                disabled={pending || refusing}
                more={more}
                moreTitle={title}
              />
            ) : (
              // No one named to wait for: who can decide it, in the buttons' place.
              <Text variant="small" tone="muted">
                {t("approval.waitingAdmin")}
              </Text>
            )}
          </AskFoot>
        ) : undefined
      }
    />
  );
}

// ── Question (ask_user) ──────────────────────────────────────────────────────

/**
 * An agent's question (`ask_user`, `meta.question`) as the request card: the question, then the choices as
 * full-width rows and "Outra resposta" for a free answer beside them; with no choices, just Responder. Once
 * answered, the same card with the answer where the choices were. Anyone in the conversation may answer, unless it is for one person: then
 * everyone else reads who it waits for, and nothing to press.
 */
export function QuestionCard({ question, asker }: { question: AgentQuestion; asker?: string }) {
  const { t, i18n } = useTranslation();
  const api = useApi();
  const orgId = useOrgId();
  const meId = useRowMeId();
  const dir = useRowDirectory();
  const c = useColors();
  const toast = useToast();
  const sheet = useSheet();
  const asks = useAskStore();
  const [answered, setAnswered] = useState<AgentQuestion | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const q = answered ?? question;
  const choices = q.choices ?? [];
  // Refused because it ended (someone answered, its run stopped): the card closes here, even if no event came.
  const [ended, setEnded] = useState(false);
  const refused = (err: unknown, failed: string) => {
    if ((err as { status?: number }).status !== 409) return toast({ title: failed, icon: "x" });
    asks?.settle(q.id);
    setEnded(true);
    setAnswered({ ...q, status: "answered", answer: null, answeredByUserId: null });
  };

  const answer = (input: { choice: string } | { text: string }) => {
    setPicking("choice" in input ? input.choice : null);
    return api.questions
      .answer(orgId, q.id, input)
      .then((res) => {
        asks?.settle(q.id);
        setAnswered({ ...res, answer: res.answer ?? ("choice" in input ? input.choice : input.text) });
      })
      .catch((err: unknown) => refused(err, t("mobile.app.failed")))
      .finally(() => setPicking(null));
  };
  const [skipping, setSkipping] = useState(false);
  const skip = () => {
    setSkipping(true);
    api.questions
      .dismiss(orgId, q.id)
      .then((res) => {
        asks?.settle(q.id);
        setAnswered(res);
      })
      .catch((err: unknown) => refused(err, t("question.skipFailed")))
      .finally(() => setSkipping(false));
  };
  const busy = picking !== null || skipping;

  // Answered, or closed with no answer: the same card, the question still its words, and who answered what where
  // the choices were.
  if (q.status === "answered") {
    const who = q.answeredByUserId && q.answeredByUserId !== meId ? dir.memberById.get(q.answeredByUserId)?.name : null;
    const said = markName(q.answer ?? "");
    return (
      <AskCard
        id={q.id}
        kind="question"
        agentId={q.agentId}
        waitsFor={null}
        lead={q.text}
        answer={{
          done: q.answer !== null && !q.withdrawn && !q.dismissed,
          words: q.withdrawn
            ? t("question.withdrawn", agentGrammar(dir.anyAgent(q.agentId)?.name ?? t("channel.unknownAgent")))
            : q.dismissed
              ? who
                ? t("question.dismissed", { name: who })
                : t("question.dismissedByYou")
              : q.answer === null
                ? t(ended ? "mobile.chat.question.taken" : "mobile.chat.question.closed")
                : who
                  ? t("mobile.chat.question.answered", { name: who, answer: said })
                  : t("mobile.chat.question.answeredByYou", { answer: said }),
          time: q.answeredAt ? whenAt(t, i18n.language, q.answeredAt) : undefined,
        }}
      />
    );
  }
  // A free answer in a sheet: "Outra resposta" beside the choices, or the question's only button.
  const write = () =>
    sheet.open(
      <PromptForm
        title={q.text}
        placeholder={t("mobile.chat.question.placeholder")}
        submitLabel={t("mobile.app.send")}
        limit={{ max: MAX_MESSAGE_LENGTH, fix: t("mobile.choices.tooLongFix") }}
        onSubmit={(text) => answer({ text }).then(() => sheet.close())}
      />,
    );
  if (!questionWaitsOn(q, meId)) {
    const person = dir.memberById.get(q.requestedForUserId ?? "")?.name ?? t("channel.unknownPerson");
    return (
      <AskCard
        id={q.id}
        kind="question"
        agentId={q.agentId}
        waitsFor={t("ask.waitingFor", { name: person })}
        lead={q.text}
      />
    );
  }
  return (
    <AskCard
      id={q.id}
      kind="question"
      agentId={q.agentId}
      asker={asker}
      waitsFor="you"
      lead={q.text}
      foot={
        <AskFoot>
          {choices.length > 0 ? (
            <View style={styles.opts}>
              {/* The kit's press: a choice eases down under the finger and taps once (the answer adds none). */}
              {choices.map((choice) => {
                const on = picking === choice;
                return (
                  <PressScale
                    key={choice}
                    to={0.98}
                    disabled={busy}
                    onPress={() => void answer({ choice })}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on, disabled: busy }}
                    style={[styles.optBox, { backgroundColor: on ? c.ink : c.sunken }]}
                    contentStyle={styles.opt}
                  >
                    <Text variant="subhead" style={[styles.optText, { color: on ? c.bg : c.ink }]}>
                      {choice}
                    </Text>
                  </PressScale>
                );
              })}
              <PressScale
                to={0.98}
                disabled={busy}
                onPress={write}
                accessibilityRole="button"
                style={[styles.optBox, styles.other, { borderColor: c.line2 }]}
                contentStyle={styles.opt}
              >
                <Text variant="subhead" tone="muted" style={styles.optText}>
                  {t("ask.otherAnswer")}
                </Text>
              </PressScale>
            </View>
          ) : (
            <Button
              variant="primary"
              size="card"
              wide
              label={t("question.answer")}
              disabled={skipping}
              onPress={write}
            />
          )}
          <Button
            variant="ghost"
            size="card"
            wide
            label={t("question.skip")}
            loading={skipping}
            disabled={picking !== null}
            onPress={skip}
          />
        </AskFoot>
      }
    />
  );
}

// ── Thread link ──────────────────────────────────────────────────────────────

/** "3 respostas" with who wrote; opens the thread. */
export function ThreadLink({ thread }: { thread: ThreadInfo }) {
  const { t, i18n } = useTranslation();
  const c = useColors();
  const surface = useSurface();
  // In a message, the conversation's shape, as its bubbles and cards.
  const cardCorners = useMessageCardCorners();
  const when = useWhen();
  const now = useNow(WORK_TICK_MS);
  // How its work stands, as the web's chip says it (ADR 0084 addendum): one state, and how long in place of the time.
  const state = thread.state === "open" ? threadWorkState(thread) : null;
  const tone = state ? threadWorkTone(state) : null;
  // At work, its worker's face leads, in its aura: the one sign of its work (ADR 0084 §26).
  const worker = tone === "working" ? thread.worker : null;
  const faces = worker
    ? [
        { type: "agent" as const, id: worker },
        ...threadFaces(thread.participants, 3).filter((f) => !(f.type === "agent" && f.id === worker)),
      ].slice(0, 2)
    : threadFaces(thread.participants, 2);
  // A return says when it comes ("Retorno às 00:32"), never for how long.
  const held = state && state !== "later" ? workTime(i18n.language, thread.since, now) : null;
  // From the touch on: its replies load while the finger is down, so it opens on them, at its end.
  const prefetch = usePrefetchConversation(useOrgId());
  return (
    <PressScale
      onPressIn={() => prefetch(thread.channelId, thread.id)}
      onPress={() => router.push(chatHref(thread.channelId, thread.id))}
      accessibilityRole="button"
      accessibilityLabel={t("mobile.chat.replies", { count: thread.replyCount })}
      // A 36-point link under the message: the slop gives it the 44 a finger needs.
      hitSlop={{ top: (TOUCH - THREAD_LINK) / 2, bottom: (TOUCH - THREAD_LINK) / 2 }}
      // As wide as its words: the press area keeps the link's size.
      fill={false}
      style={[styles.tlinkBox, surface, cardCorners]}
      contentStyle={styles.tlink}
    >
      <View style={styles.faces}>
        {faces.map((f, i) => (
          <View key={`${f.type}:${f.id}`} style={i > 0 ? styles.overlap : undefined}>
            <Face who={f} size={20} live={false} mode={f.type === "agent" && f.id === worker ? "run" : "idle"} />
          </View>
        ))}
      </View>
      {thread.replyCount > 0 ? (
        <>
          <Count value={thread.replyCount} size={13} />
          <Text variant="label" tone="ink2">
            {t("mobile.chat.repliesWord", { count: thread.replyCount })}
          </Text>
        </>
      ) : (
        <Text variant="label" tone="ink2">
          {t("mobile.chat.thread")}
        </Text>
      )}
      {state ? (
        <View style={styles.tstate}>
          {tone === "working" ? null : tone === "you" ? (
            <WaitMark size={8} still />
          ) : (
            <Icon name="clock" size={14} color={c.faint} />
          )}
          <Text
            variant="footnote"
            numberOfLines={1}
            style={[styles.bold, { color: tone === "working" ? c.agent : tone === "you" ? c.amberInk : c.muted }]}
          >
            {threadWorkWord(t, state, { at: thread.laterAt, locale: i18n.language, now })}
          </Text>
        </View>
      ) : null}
      <Text variant="footnote" tone="faint" numberOfLines={1} style={styles.shrink}>
        {thread.state === "closed"
          ? ` · ${t("mobile.chat.closed")}`
          : state
            ? held
              ? ` · ${held}`
              : ""
            : ` · ${when.short(thread.lastActivityAt)}`}
      </Text>
      <Disclosure />
    </PressScale>
  );
}

/**
 * Under a picture, a video or a PDF posted in a conversation, once it has comments (ADR 0208): who commented,
 * "3 comments on the image" and when, the look of a thread's link; a tap opens the file, its conversation under it.
 */
export function FileCommentsLink({
  talk,
  media,
  onPress,
}: {
  talk: Pick<FileConversation, "count" | "lastAt" | "participants">;
  media: "image" | "video" | "pdf";
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const surface = useSurface();
  // In a message, the conversation's shape, as its bubbles and cards.
  const cardCorners = useMessageCardCorners();
  const when = useWhen();
  const faces = threadFaces(talk.participants, 2);
  const label = t(`files.comments.line.${media}` as "files.comments.line.image", { count: talk.count });
  return (
    <PressScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: (TOUCH - THREAD_LINK) / 2, bottom: (TOUCH - THREAD_LINK) / 2 }}
      fill={false}
      style={[styles.tlinkBox, surface, cardCorners]}
      contentStyle={styles.tlink}
    >
      <View style={styles.faces}>
        {faces.map((f, i) => (
          <View key={`${f.type}:${f.id}`} style={i > 0 ? styles.overlap : undefined}>
            <Face who={f} size={20} live={false} />
          </View>
        ))}
      </View>
      <Text variant="label" tone="ink2" numberOfLines={1} style={styles.shrink}>
        {label}
      </Text>
      {talk.lastAt ? (
        <Text variant="footnote" tone="faint" numberOfLines={1}>
          {` · ${when.short(talk.lastAt)}`}
        </Text>
      ) : null}
      <Disclosure />
    </PressScale>
  );
}

/**
 * Under a message of a channel whose agents reply in threads (ADR 0214), before its thread has a reply: "Ada is
 * replying in the thread", opening it. The thread's own link takes its place with the first reply.
 */
export function ThreadReplyingLink({
  channelId,
  threadId,
  agentIds,
}: {
  channelId: string;
  threadId: string;
  agentIds: string[];
}) {
  const { t } = useTranslation();
  const dir = useRowDirectory();
  const surface = useSurface();
  // In a message, the conversation's shape, as its bubbles and cards.
  const cardCorners = useMessageCardCorners();
  const label = t("threads.line.replying", {
    count: agentIds.length,
    names: joinNames(
      agentIds.map((id) => dir.agentById.get(id)?.name ?? ""),
      t,
    ),
  });
  return (
    <PressScale
      onPress={() => router.push(chatHref(channelId, threadId))}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: (TOUCH - THREAD_LINK) / 2, bottom: (TOUCH - THREAD_LINK) / 2 }}
      fill={false}
      style={[styles.tlinkBox, surface, cardCorners]}
      contentStyle={styles.tlink}
    >
      {/* Each replying agent's face in its own aura (ADR 0084 §26), never one sign in the first one's colour. */}
      <View style={styles.faces}>
        {agentIds.slice(0, 2).map((id, i) => (
          <View key={id} style={i > 0 ? styles.overlap : undefined}>
            <Face who={{ type: "agent", id }} size={20} live={false} mode="run" />
          </View>
        ))}
      </View>
      <Text variant="label" tone="ink2" numberOfLines={1} style={styles.shrink}>
        {label}
      </Text>
      <Disclosure />
    </PressScale>
  );
}

/** The thread's link under a message: 36 drawn, its target grown to 44. */
const THREAD_LINK = 36;

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  bold: { fontWeight: "600" },
  // A thread's state beside its count: the mark centred on the words' line, 4 apart.
  tstate: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 },
  flip: { transform: [{ rotate: "180deg" }] },
  pressed: { opacity: 0.85 },
  // Requests sharing one card: blocks edge to edge across the card, each with a hairline above (never a plate in a
  // card), decided ones quieter.
  items: { marginTop: 2, marginHorizontal: -16 },
  // A run's requests, unfolded under it or in the name line's place: the same blocks.
  nested: { marginHorizontal: -16 },
  // A request's or a run's block: its words, then its buttons under them, the card's gap between.
  item: { gap: 8 },
  divided: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  itemDone: { opacity: 0.7 },
  // A request's words, the card's whole width from its edge (no mark beside them): its title, where, its why.
  itemWords: { alignSelf: "stretch", gap: 2 },
  // Its title and the chevron after it, on the title's first line.
  itemTitle: { flexDirection: "row", alignItems: "flex-start", gap: 3 },
  runMore: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", marginTop: 4 },
  // A question's answers: full-width rows in the card's strip.
  opts: { gap: 8 },
  // A choice: its box (the color, the corner) and the row inside it, which grows with its words.
  optBox: { borderRadius: 14 },
  opt: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: TOUCH,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  // An option's word, as every card's options: the card's text (15), medium.
  optText: { flexShrink: 1, fontWeight: "500" },
  other: { backgroundColor: "transparent", borderWidth: 1 },
  tlinkBox: { alignSelf: "flex-start", maxWidth: "100%", borderRadius: 10 },
  // Its faces start where the bubble's words over it do (`MESSAGE_CARD_X`), as every card's content.
  tlink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: THREAD_LINK,
    paddingHorizontal: MESSAGE_CARD_X,
  },
  faces: { flexDirection: "row", marginRight: 2 },
  overlap: { marginLeft: -6 },
});
