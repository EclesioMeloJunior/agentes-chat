import {
  ApiError,
  type Approval,
  useApproval,
  useApprovals,
  useChannels,
  useDecideApproval,
} from "@agenteschat/client";
import { approvalLine } from "@agenteschat/client/lib/approval-card";
import { aheadPhase } from "@agenteschat/client/lib/approval-kind";
import { aheadEndLine, alwaysRoutineName, approvalWaitsFor } from "@agenteschat/client/lib/approval-words";
import { nextLabel } from "@agenteschat/client/lib/format";
import { LinearGradient } from "expo-linear-gradient";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Button,
  EmptyState,
  GroupedHeader,
  GroupedList,
  GroupedRow,
  LineIcon,
  Locked,
  SCREEN_X,
  SkeletonList,
  Text,
  useToast,
} from "@/ui";
import { router } from "@/ui/navigation";
import { ToastAnchorInView } from "@/ui/Toast";
import { MessageText } from "../chat/MessageText";
import { withOpacity } from "../chat/turn";
import { AgentFace } from "../shared/Face";
import { LoadFailed } from "../shared/FirstUse";
import { useColors, useDirectory, useNow, useOrgId, useOwnerRoles } from "../shared/hooks";
import { genderOf } from "../shared/logic";
import { approvalOwnerOf, ownerNameIn } from "../shared/owner";
import { PushedLargeTitle } from "../shared/PushedLargeTitle";
import { successHaptic } from "../shared/parts";
import { TextArea } from "../shared/TextArea";
import { ApprovalDecision } from "./ApprovalDecision";
import {
  approvalAction,
  approvalRisk,
  approvalSaid,
  approvalWrites,
  approveAlwaysHint,
  approveAlwaysLabel,
  approveAlwaysOffered,
  approveAlwaysToast,
} from "./logic";
import {
  ApprovalAheadLine,
  ApprovalEmailLetter,
  ApprovalMark,
  ApprovalWarningLine,
  approvalHeadline,
  HeldLine,
  promptRefusal,
  useApprovalWhere,
  useCancelAhead,
} from "./parts";
import { useWhenAsks } from "./when-asks";

/**
 * A request, from anywhere (deep link `approval/<id>`), on a pushed screen with the system's back (ADR 0218, ADR
 * 0273): who asks and where (the agent's face, its name, the channel), the action as the screen's title, the service's
 * mark and where it acts, its one warning and the agent's why, whole; then what will change (the text it writes, as the
 * app draws messages, cut at about twelve lines with "See the whole text" pushing it whole; an email as it goes),
 * "Always approve" as a switch for next time where its kind allows it and, for who manages its agent, "Ask before
 * acting" with that agent's choice now (ADR 0173; the conversation's card has no link for it), and "Request details"
 * pushing the values it runs with, where it came from, who may decide, until when it holds and the run's steps. Nothing
 * counts down here.
 * The decision is pinned at the screen's foot: Refuse and Approve (held, for high risk). Refuse asks as the cards do:
 * the system's alert with the optional reason on iOS; where alerts take no text (Android) the reason field shows on the
 * screen in answer to the tap (its keyboard up then), with Cancel and Refuse. The deep link's `refuse` (Android's
 * cards) opens there, the keyboard down until the person taps the field; its Cancel goes back, as the alert's leaves
 * everything as it was.
 */
export function ApprovalSheet({
  id,
  refuse: startRefusing = false,
  onClose,
}: {
  id: string;
  refuse?: boolean;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const orgId = useOrgId();
  const dir = useDirectory();
  const roles = useOwnerRoles();
  const now = useNow();
  const toast = useToast();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const approval = useApproval(orgId, id);
  const known = useApprovals(orgId).data;
  const channels = useChannels(orgId);
  const decide = useDecideApproval(orgId);
  const cancelAhead = useCancelAhead();
  const [refusing, setRefusing] = useState(startRefusing);
  const [reason, setReason] = useState("");
  const [always, setAlways] = useState(false);
  // The decision's height, so the request scrolls clear of it.
  const [dockHeight, setDockHeight] = useState(140);
  const a = approval.data;
  const when = useWhenAsks(a);
  const agent = a ? dir.agentById.get(a.agentId) : undefined;
  const name = agent?.name ?? "";
  const g = genderOf(name);
  const channel = a ? channels.data?.find((x) => x.id === a.channelId) : undefined;
  const runAt = a?.runAt ? nextLabel(i18n.language, a.runAt) : null;

  /** `withAlways`: "Always approve", this one and the agent's next ones of its kind; `why`: a refusal's reason. */
  const done = (decision: "approve" | "refuse", withAlways = false, why = reason) => {
    if (!a) return;
    decide.mutate(
      {
        id: a.id,
        decision,
        ...(withAlways ? { always: true } : {}),
        ...(decision === "refuse" && why.trim() ? { reason: why.trim() } : {}),
      },
      {
        onSuccess: () => {
          successHaptic();
          toast({
            ...(withAlways
              ? approveAlwaysToast(t, name, alwaysRoutineName(t, a))
              : {
                  title: decision === "approve" ? t("mobile.approval.approved") : t("mobile.approval.refused"),
                  subtitle:
                    decision === "approve"
                      ? runAt
                        ? t("mobile.approval.approvedAhead", { when: runAt })
                        : t(`mobile.approval.approvedSub${g}`, { name })
                      : t(`mobile.approval.refusedSub${g}`, { name }),
                }),
            agentId: a.agentId,
          });
          onClose();
        },
        onError: () => toast({ title: t("mobile.app.failed"), icon: "x" }),
      },
    );
  };

  // Refuse: the system's alert where it takes the reason (iOS), else the field on the screen.
  const askRefusal = () => {
    if (Platform.OS === "ios") promptRefusal(t, name, (why) => done("refuse", false, why));
    else setRefusing(true);
  };

  let body: ReactNode;
  let decision: ReactNode = null;
  if (!a) {
    body =
      approval.error instanceof ApiError && approval.error.status === 404 ? (
        <EmptyState size="inline" title={t("mobile.approval.notFound")} />
      ) : approval.isError ? (
        <LoadFailed onRetry={() => void approval.refetch()} />
      ) : (
        // Loading: the request's own shape (who asks, what), never a spinner; at the screen's edges, as a list's rows.
        <View style={styles.bleed}>
          <SkeletonList rows={2} />
        </View>
      );
  } else {
    const pending = a.status === "pending" && new Date(a.expiresAt).getTime() > now;
    const waitsOn = approvalLine([a], known).get(a.id)?.waitsOn;
    const high = approvalRisk(a) === "high";
    // The owner it was asked under, else its agent's: a person, or a role (ADR 0085, addendum of 2026-11-21), which
    // decides as whoever holds it, unless the request names its own deciders.
    const ownerOf = approvalOwnerOf(a, agent);
    const ownerName = ownerNameIn(ownerOf, dir.memberById, roles);
    const owner = approvalWaitsFor(a, ownerName);
    const holders = !a.approvers?.label && ownerOf.ownerRoleId ? ownerName : undefined;
    const top = <RequestTop approval={a} name={name} channel={channel?.name} brief={refusing} />;
    // The decision stays at the screen's foot while the request scrolls under it: the two buttons alone (what they let
    // the agent do is the screen above them).
    if (!refusing)
      decision = pending ? (
        a.canDecide ? (
          // The same decision as the request's card, at the screen's size; what the ⋯ holds there is above, under
          // "Next time".
          <ApprovalDecision
            size="md"
            high={high}
            label={
              high
                ? t("mobile.approval.hold")
                : approvalAction(a) === "draft"
                  ? t("approval.approve.draft")
                  : t("mobile.approval.approve")
            }
            refuseLabel={t("mobile.approval.refuse")}
            onApprove={() => done("approve", always)}
            onRefuse={askRefusal}
            disabled={decide.isPending}
            loading={decide.isPending}
          />
        ) : (
          <Text variant="small" tone="muted" style={styles.note}>
            {holders
              ? t("mobile.approval.onlyOwnerRole", { role: holders })
              : owner
                ? t("mobile.approval.onlyOwner", { name: owner })
                : t("mobile.approval.onlyAdmins")}
          </Text>
        )
      ) : waitsOn ? (
        // Approved, waiting for a request asked before it: what for, and what moves it.
        <>
          <Text variant="small" tone="muted" style={styles.note}>
            {t("mobile.approval.status.approved")}
          </Text>
          <HeldLine approval={a} waitsOn={waitsOn} />
        </>
      ) : aheadPhase(a) === "scheduled" && runAt ? (
        <>
          <Text variant="small" tone="muted" style={styles.note}>
            {t("mobile.approval.status.scheduled", { when: runAt })}
          </Text>
          {a.canCancel ? (
            <Button
              variant="secondary"
              wide
              label={t("approval.ahead.cancel")}
              loading={cancelAhead.pending}
              onPress={() => cancelAhead.cancel(a.id, onClose)}
            />
          ) : null}
        </>
      ) : (
        <Text variant="small" tone="muted" style={styles.note}>
          {aheadEndLine(t, a) ?? t(`mobile.approval.status.${a.status === "pending" ? "expired" : a.status}`)}
        </Text>
      );
    body = refusing ? (
      <View style={styles.form}>
        {top}
        <Text variant="small" tone="muted">
          {t("mobile.approval.refuseTitle")}
        </Text>
        <Locked when={decide.isPending}>
          <TextArea
            value={reason}
            onChangeText={setReason}
            placeholder={t(`mobile.approval.whyPlaceholder${g}`, { name })}
            accessibilityLabel={t(`mobile.approval.whyPlaceholder${g}`, { name })}
            // Shown by Refuse on this screen: the person is already writing. Opened on it: they tap it first.
            autoFocus={!startRefusing}
          />
        </Locked>
        <View style={styles.pair}>
          <View style={styles.half}>
            <Button
              variant="secondary"
              wide
              label={t("mobile.common.cancel")}
              disabled={decide.isPending}
              onPress={startRefusing ? onClose : () => setRefusing(false)}
            />
          </View>
          <View style={styles.half}>
            <Button
              variant="primary"
              wide
              label={t("mobile.approval.refuse")}
              loading={decide.isPending}
              onPress={() => done("refuse")}
            />
          </View>
        </View>
      </View>
    ) : (
      <>
        {top}
        {/* What will change: an email as it goes, else the text it writes (none for an action that writes none). */}
        {a.email ? (
          <View style={styles.apart}>
            <ApprovalEmailLetter email={a.email} full />
          </View>
        ) : (
          <RequestText approval={a} />
        )}
        {pending && a.canDecide && (approveAlwaysOffered(a) || when.shown) ? (
          <View>
            <GroupedHeader>{t("mobile.approval.sheet.nextTime")}</GroupedHeader>
            <GroupedList>
              {/* What it covers behind its ⓘ: the screen ends on its buttons, not on a paragraph. */}
              {approveAlwaysOffered(a) ? (
                <GroupedRow
                  label={approveAlwaysLabel(t, a)}
                  labelLines={2}
                  toggle={always}
                  disabled={decide.isPending}
                  onPress={() => setAlways((on) => !on)}
                  hint={{
                    name: t("common.about", { label: approveAlwaysLabel(t, a) }),
                    text: approveAlwaysHint(t, a, name || t("channel.unknownAgent")),
                  }}
                />
              ) : null}
              {/* When its agent asks, the label and the value one sentence with the picker's verb ("Ask before acting:
                  Only when risky"), "like the workspace" after the value while it follows the workspace's choice. It
                  changes in its row through the picker (the value's up-down mark), never on a screen. The
                  conversation's card no longer offers it. */}
              {when.shown ? (
                <GroupedRow
                  label={t("approvalsLevel.whenAsks")}
                  labelLines={2}
                  value={when.value}
                  valueNote={when.note}
                  menu
                  disabled={decide.isPending || when.pending}
                  onPress={when.open}
                />
              ) : null}
            </GroupedList>
          </View>
        ) : null}
        {/* The values it runs with, where it came from and who may decide: one tap away, on a screen of their own. */}
        <View style={styles.apart}>
          <GroupedList>
            <GroupedRow
              label={t("approval.requestDetails")}
              chevron
              onPress={() => router.push(`/approval-details/${a.id}`)}
            />
          </GroupedList>
        </View>
      </>
    );
  }

  const dock = decision ? (
    <View
      onLayout={(e) => setDockHeight(Math.ceil(e.nativeEvent.layout.height) + 24)}
      style={[
        styles.dock,
        { paddingBottom: insets.bottom + 12 },
        // Android: Material 3's docked bar, in the bars' tone with no line over it.
        Platform.OS === "android"
          ? { backgroundColor: c.chrome, borderTopWidth: 0 }
          : { backgroundColor: c.grouped, borderColor: c.line },
      ]}
    >
      {decision}
      {/* Android: the snackbar keeps over the decision (its own height) while the request is in view. */}
      {Platform.OS === "android" ? <ToastAnchorInView height={dockHeight - 24} /> : null}
    </View>
  ) : null;
  return (
    <PushedLargeTitle title="" collapsed grouped keyboard bottomInset={dock ? dockHeight : 24} dock={dock}>
      <View style={styles.in}>{body}</View>
    </PushedLargeTitle>
  );
}

/**
 * The request's top: the asking agent's face with its name and the channel (where it came from is in its details),
 * the action as the screen's title, the service's mark with where it acts, its one warning, then the agent's why,
 * whole, in the body's size. `brief`: over the refusal's field, the why left out.
 */
function RequestTop({
  approval: a,
  name,
  channel,
  brief,
}: {
  approval: Approval;
  name: string;
  channel: string | undefined;
  brief: boolean;
}) {
  const { t, i18n } = useTranslation();
  const where = useApprovalWhere(a);
  const said = approvalSaid(a);
  const who = [name, channel ? `#${channel}` : null].filter(Boolean).join(" · ");
  return (
    <View style={styles.top}>
      <View style={styles.meta}>
        <AgentFace agentId={a.agentId} size={20} live={false} />
        <Text variant="subhead" tone="muted" numberOfLines={1} style={styles.shrink}>
          {who || t("mobile.approval.asksYou")}
        </Text>
      </View>
      <Text variant="title2" accessibilityRole="header" style={styles.title}>
        {approvalHeadline(t, a, i18n.language)}
      </Text>
      {/* The service's mark on the words' first line, also when they wrap. */}
      <View style={styles.target}>
        <LineIcon variant="subhead" size={16}>
          <ApprovalMark approval={a} size={16} bare />
        </LineIcon>
        <Text variant="subhead" tone="muted" style={styles.shrink}>
          {where.target}
        </Text>
      </View>
      <ApprovalWarningLine approval={a} large />
      {/* The agent's why in plain words, whole: not a row among the facts. */}
      {!brief && said ? (
        <Text
          variant="body"
          tone="ink2"
          style={styles.why}
          accessibilityLabel={`${t("mobile.approval.sheet.why")}: ${said}`}
        >
          {said}
        </Text>
      ) : null}
      {brief ? null : <ApprovalAheadLine approval={a} />}
    </View>
  );
}

/** About twelve lines of the page's text (24 points each): past it, the text is cut and opens whole on its screen. */
const TEXT_CAP = 12 * 24;

/**
 * What a request will write, in a group under its label ("New description"): the text as the app draws messages, at
 * the page's size; a long one cut at `TEXT_CAP` with a fade, and "See the whole text ›" pushing it whole.
 */
function RequestText({ approval: a }: { approval: Approval }) {
  const { t } = useTranslation();
  const c = useColors();
  const [long, setLong] = useState(false);
  const writes = approvalWrites(a);
  if (!writes) return null;
  return (
    <View>
      <GroupedHeader>{t(`approval.change.${writes.kind}`)}</GroupedHeader>
      <GroupedList>
        <View key="text" style={styles.text}>
          <View style={styles.textCut}>
            {/* Its own height, uncut: whether it runs past the cap. */}
            <View onLayout={(e) => setLong(e.nativeEvent.layout.height > TEXT_CAP + 1)}>
              <MessageText body={writes.text} />
            </View>
          </View>
          {long ? (
            <LinearGradient
              pointerEvents="none"
              colors={[withOpacity(c.raised, 0), c.raised]}
              style={styles.textFade}
            />
          ) : null}
        </View>
        {long ? (
          <GroupedRow
            key="whole"
            label={t("approval.seeWholeText")}
            chevron
            onPress={() => router.push(`/approval-text/${a.id}`)}
          />
        ) : null}
      </GroupedList>
    </View>
  );
}

const styles = StyleSheet.create({
  // The rows' shape runs to the screen's edges, as a list's rows do, not inside its padding.
  bleed: { marginHorizontal: -SCREEN_X },
  in: { paddingHorizontal: SCREEN_X, paddingTop: 8 },
  // Writing a refusal's reason: the top, the field and its buttons, apart.
  form: { gap: 16 },
  // A group with no header of its own stands as far from the one above as a header would.
  apart: { marginTop: 24 },
  // The decision, pinned at the screen's foot over what scrolls.
  dock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    gap: 8,
    paddingHorizontal: SCREEN_X,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  top: { gap: 8 },
  meta: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontWeight: "700", marginTop: 4 },
  target: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  why: { marginTop: 8 },
  // The text inside its group, at the rows' sides; cut at the cap, faded at the cut.
  text: { paddingHorizontal: 16, paddingVertical: 14 },
  textCut: { maxHeight: TEXT_CAP, overflow: "hidden" },
  textFade: { position: "absolute", left: 0, right: 0, bottom: 14, height: 48 },
  shrink: { flexShrink: 1 },
  pair: { flexDirection: "row", gap: 8 },
  half: { flex: 1 },
  note: { textAlign: "center" },
});
