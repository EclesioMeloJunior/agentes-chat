import { ApiError, type Approval, useApproval, useChannels } from "@agenteschat/client";
import { approvalOriginWords } from "@agenteschat/client/lib/approval-origin";
import { approvalDetail } from "@agenteschat/client/lib/approval-review";
import { approvalWaitsFor, requesterDecidesLine } from "@agenteschat/client/lib/approval-words";
import { upcomingAt, whenAt } from "@agenteschat/client/lib/format";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { EmptyState, GroupedFooter, GroupedHeader, GroupedList, GroupedRow, SCREEN_X, SkeletonList } from "@/ui";
import { MessageText } from "../chat/MessageText";
import { ApprovalTrail } from "../chat/ToolCalls";
import { LoadFailed } from "../shared/FirstUse";
import { useDirectory, useNow, useOrgId, useOwnerRoles } from "../shared/hooks";
import { agentLook } from "../shared/logic";
import { approvalOwnerOf, ownerNameIn } from "../shared/owner";
import { PushedLargeTitle } from "../shared/PushedLargeTitle";
import { approvalTable, approvalWrites } from "./logic";
import { useConnectorNamer } from "./parts";

/** A value longer than this goes under its label, whole, instead of squeezed at the row's end. */
const SHORT_VALUE = 22;

/**
 * A request's screen while it loads, isn't there any more or failed to load: the rows' shape, never a spinner; the
 * request itself once it's here (`children`).
 */
function Loaded({ query, children }: { query: ReturnType<typeof useApproval>; children: (a: Approval) => ReactNode }) {
  const { t } = useTranslation();
  const a = query.data;
  if (a) return <>{children(a)}</>;
  if (query.error instanceof ApiError && query.error.status === 404)
    return <EmptyState size="inline" title={t("mobile.approval.notFound")} />;
  if (query.isError) return <LoadFailed onRetry={() => void query.refetch()} />;
  return (
    <View style={styles.bleed}>
      <SkeletonList rows={3} />
    </View>
  );
}

/**
 * "Request details" (route `approval-details/<id>`, ADR 0273), one tap from the request's screen: what the agent will
 * do, the service and each value it runs with in words, with the exact call under them (only this once, with these
 * values); then where it came from (when and where it was asked, a routine or nobody watching), who may decide while
 * it waits and until when it holds; the run's steps at the end.
 */
export function ApprovalDetailsScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const query = useApproval(useOrgId(), id);
  return (
    <PushedLargeTitle title={t("approval.requestDetails")} grouped>
      <View style={styles.in}>
        <Loaded query={query}>{(a) => <RequestDetails approval={a} />}</Loaded>
      </View>
    </PushedLargeTitle>
  );
}

function RequestDetails({ approval: a }: { approval: Approval }) {
  const { t, i18n } = useTranslation();
  const orgId = useOrgId();
  const dir = useDirectory();
  const roles = useOwnerRoles();
  const now = useNow();
  const channels = useChannels(orgId);
  const nameOf = useConnectorNamer(a);
  const tt = t as unknown as (key: string, options?: Record<string, unknown>) => string;
  const agent = dir.agentById.get(a.agentId);
  const name = agent?.name ?? t("channel.unknownAgent");
  const channel = channels.data?.find((x) => x.id === a.channelId);
  const pending = a.status === "pending" && new Date(a.expiresAt).getTime() > now;
  // Through which service, then the values it runs with, whole; a built-in tool's action in words.
  const facts = approvalTable(a, Number.POSITIVE_INFINITY, nameOf, true);
  const detail = !a.connector && !a.email ? approvalDetail(a) : null;
  const call = `${a.tool}(${Object.keys(a.params ?? {}).join(", ")})`;
  // Who may decide: the people it names, else the owner it was asked under or its agent's (a person, or a role: ADR
  // 0085, addendum of 2026-11-21), and who administers.
  const ownerOf = approvalOwnerOf(a, agent);
  const ownerName = ownerNameIn(ownerOf, dir.memberById, roles);
  const owner = approvalWaitsFor(a, ownerName);
  const holders = !a.approvers?.label && ownerOf.ownerRoleId ? ownerName : undefined;
  const deciders = [
    holders
      ? t("mobile.approval.onlyOwnerRole", { role: holders })
      : owner
        ? t("mobile.approval.onlyOwner", { name: owner })
        : t("mobile.approval.onlyAdmins"),
    requesterDecidesLine(t, a),
  ]
    .filter(Boolean)
    .join("\n");
  const asked = [whenAt(t, i18n.language, a.createdAt), channel ? `#${channel.name}` : null]
    .filter(Boolean)
    .join(" · ");
  const origin = approvalOriginWords(a);
  return (
    <>
      {detail || facts.length > 0 ? (
        <View>
          <GroupedHeader>{t("mobile.approval.details.does", { name })}</GroupedHeader>
          <GroupedList>
            {detail ? <GroupedRow key="detail" label={detail} labelLines={4} /> : null}
            {facts.map((f) => {
              const label = f.label ?? t("mobile.approval.sheet.service");
              return f.value.length > SHORT_VALUE ? (
                <GroupedRow key={label} label={label} sub={f.value} subLines={8} />
              ) : (
                <GroupedRow key={label} label={label} value={f.value} />
              );
            })}
          </GroupedList>
          {/* The exact call between backticks: drawn as code. */}
          <GroupedFooter>{t("mobile.approval.details.exact", { call })}</GroupedFooter>
        </View>
      ) : null}
      <View>
        <GroupedHeader>{t("mobile.approval.details.from")}</GroupedHeader>
        <GroupedList>
          {asked.length > SHORT_VALUE ? (
            <GroupedRow key="asked" label={t("mobile.approval.details.asked")} sub={asked} subLines={2} />
          ) : (
            <GroupedRow key="asked" label={t("mobile.approval.details.asked")} value={asked} />
          )}
          {/* Asked by a routine, or while nobody watched (ADR 0053 §8). */}
          {origin ? <GroupedRow key="origin" label={tt(origin.key, origin.values)} labelLines={3} /> : null}
          {pending ? (
            <GroupedRow key="deciders" label={t("approvals.panel.deciders")} sub={deciders} subLines={4} />
          ) : null}
          {pending ? (
            <GroupedRow
              key="until"
              label={t("approval.validUntil", { when: upcomingAt(t, i18n.language, a.expiresAt) })}
              labelLines={2}
            />
          ) : null}
        </GroupedList>
      </View>
      <View style={styles.trail}>
        <ApprovalTrail approval={a} color={agentLook(agent).color} />
      </View>
    </>
  );
}

/**
 * The whole text a request will write (route `approval-text/<id>`, ADR 0273), under its label as the title ("New
 * description"): the request's screen cuts a long one at about twelve lines.
 */
export function ApprovalTextScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const query = useApproval(useOrgId(), id);
  const writes = query.data ? approvalWrites(query.data) : null;
  return (
    <PushedLargeTitle title={writes ? t(`approval.change.${writes.kind}`) : ""}>
      <View style={styles.page}>
        <Loaded query={query}>
          {() =>
            writes ? (
              <MessageText body={writes.text} />
            ) : (
              <EmptyState size="inline" title={t("mobile.approval.notFound")} />
            )
          }
        </Loaded>
      </View>
    </PushedLargeTitle>
  );
}

const styles = StyleSheet.create({
  // The rows' shape runs to the screen's edges, as a list's rows do, not inside its padding.
  bleed: { marginHorizontal: -SCREEN_X },
  in: { paddingHorizontal: SCREEN_X },
  page: { paddingHorizontal: SCREEN_X, paddingTop: 8 },
  trail: { marginTop: 24 },
});
