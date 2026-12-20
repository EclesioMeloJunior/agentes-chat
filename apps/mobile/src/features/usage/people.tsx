import type { Agent, AppNotification, PersonLimitCard, UsagePlace } from "@agenteschat/client";
import {
  keys,
  useApi,
  usePeopleUsage,
  usePersonUsage,
  useRaisePersonLimit,
  useRefuseMoreUsage,
} from "@agenteschat/client";
import { mayAsk } from "@agenteschat/client/lib/audience";
import { errorText } from "@agenteschat/client/lib/errors";
import { formatDecimal, formatShortDate, formatUsd, relativeTime } from "@agenteschat/client/lib/format";
import { agentGrammar } from "@agenteschat/client/lib/grammar";
import { type PersonRow, personAmount } from "@agenteschat/client/lib/person-usage";
import { rightHandOf } from "@agenteschat/client/lib/right-hand";
import { useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { useOrg } from "@/providers/org";
import {
  Button,
  Disclosure,
  EmptyState,
  EventPillAction,
  EventPillText,
  InfoHint,
  MEDIA_ROW,
  MediaRow,
  RowPressable,
  SkeletonList,
  Text,
  useToast,
} from "@/ui";
import { router } from "@/ui/navigation";
import { AskDone, AskWaiting } from "../chat/asks";
import { useOpenDm } from "../new/useOpenDm";
import { Face } from "../shared/Face";
import { LoadFailed } from "../shared/FirstUse";
import { useColors, useDirectory, useMeId } from "../shared/hooks";
import { agentLook } from "../shared/logic";
import { hasPeopleUsage, peopleMonthLine } from "./logic";
import { PersonDays } from "./PersonUsageScreen";
import { Meter, UsageCard } from "./parts";

/*
 * Uso › Pessoas on the phone (ADR 0141), as the web's: each person with their month against their limit and what they
 * do now (who sees money), or one's own month in percentages; and a request for more, answered in Atividade.
 */

const place = (t: TFunction, p: UsagePlace, agent: string) =>
  p.kind === "channel"
    ? t("peopleUsage.now.channel", { agent, channel: p.channelName ?? "" })
    : p.kind === "routine"
      ? t("peopleUsage.now.routine", { name: p.routineName ?? "" })
      : p.kind === "hidden"
        ? t("peopleUsage.now.hidden", { agent })
        : t("peopleUsage.now.private", { agent });

function nowLine(t: TFunction, locale: string, agentName: (id: string) => string, p: PersonRow) {
  if (p.now) return place(t, p.now.place, agentName(p.now.agentId));
  return p.lastActiveAt
    ? t("peopleUsage.now.last", { when: relativeTime(t, locale, p.lastActiveAt) })
    : t("peopleUsage.now.never");
}

function FirstRequest({ agent }: { agent: Agent | undefined }) {
  const { t } = useTranslation();
  const { org } = useOrg();
  const openDm = useOpenDm();
  return (
    <EmptyState
      size="page"
      agent={agent ? agentLook(agent) : true}
      title={t("peopleUsage.emptyTitle")}
      subtitle={t("peopleUsage.empty")}
      action={
        agent && mayAsk(org, agent) ? (
          <Button
            variant="primary"
            wrap
            label={t("common.askAgent", agentGrammar(agent.name))}
            onPress={() => openDm({ agentId: agent.id }, { compose: true })}
          />
        ) : null
      }
    />
  );
}

/** Who sees money: each person, their month against the limit, and "Agora" as the second line. */
export function PeopleList() {
  const { t, i18n } = useTranslation();
  const { orgId } = useOrg();
  const c = useColors();
  const dir = useDirectory();
  const usage = usePeopleUsage(orgId);
  if (usage.isLoading) return <SkeletonList rows={4} />;
  if (!usage.data) return <LoadFailed onRetry={() => void usage.refetch()} />;
  const data = usage.data;
  if (!hasPeopleUsage(data.people)) return <FirstRequest agent={rightHandOf(dir.agents)} />;
  const agentName = (id: string) => dir.nameOf({ type: "agent", id });
  const tone = (p: PersonRow) => (p.state === "at" ? c.danger : p.state === "near" ? c.warn : undefined);
  const month = (
    <Text variant="footnote" tone="muted">
      {peopleMonthLine(t, i18n.language, data)}
    </Text>
  );
  return (
    <UsageCard icon="members" title={t("peopleUsage.title")}>
      {/* Any person's amount an estimate (≈): what that means is behind the month line's ⓘ. */}
      {data.people.some((p) => p.estimated) ? (
        <InfoHint
          name={t("common.about", { label: t("usageViews.apiPrice") })}
          text={t("usageViews.apiPriceHint")}
          variant="footnote"
        >
          {month}
        </InfoHint>
      ) : (
        month
      )}
      {data.people.map((p, i) => {
        const amount = personAmount(t, i18n.language, p.estimated, p.monthUsd);
        const limit =
          p.limitUsd === null
            ? t("peopleUsage.meter.noLimit")
            : t("peopleUsage.meter.of", { limit: formatDecimal(i18n.language, p.limitUsd) });
        const now = nowLine(t, i18n.language, agentName, p);
        return (
          <RowPressable
            key={p.userId}
            hold
            accessibilityRole="button"
            accessibilityLabel={`${p.name}, ${amount} ${limit}, ${now}, ${t("peopleUsage.drawer.days")}`}
            onPress={() => router.push({ pathname: "/person-usage/[id]", params: { id: p.userId } })}
            style={[styles.row, i > 0 && { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth }]}
          >
            <MediaRow
              size="row"
              face={<Face who={{ type: "person", id: p.userId }} size={MEDIA_ROW.row.face} live={false} />}
              name={p.name}
              end={<Disclosure />}
            >
              <Text variant="footnote" tone="ink2" style={styles.tabular}>{`${amount} ${limit}`}</Text>
              {p.limitUsd !== null ? (
                <Meter value={Math.min(100, p.percent ?? 0)} label={p.name} mark={80} color={tone(p)} />
              ) : null}
              <Text variant="footnote" tone={p.now ? "ink" : "muted"}>
                {now}
              </Text>
            </MediaRow>
          </RowPressable>
        );
      })}
    </UsageCard>
  );
}

/** Seu uso: one's own month, in percentages of the limit (never money). */
export function MyUsageCard() {
  const { t, i18n } = useTranslation();
  const { orgId } = useOrg();
  const c = useColors();
  const usage = usePersonUsage(orgId, useMeId());
  const data = usage.data;
  if (!data) return usage.isLoading ? <SkeletonList rows={2} /> : <LoadFailed onRetry={() => void usage.refetch()} />;
  const l = data.limit;
  const tone = l.state === "at" ? c.danger : l.state === "near" ? c.warn : undefined;
  return (
    <UsageCard
      icon="chart"
      title={
        l.percent === null
          ? t("peopleUsage.mine.noLimit")
          : t("peopleUsage.mine.title", { percent: Math.round(l.percent) })
      }
      footer={t("peopleUsage.mine.renews", { date: formatShortDate(i18n.language, data.renewsAt, false, "UTC") })}
    >
      {l.percent !== null ? (
        <Meter value={Math.min(100, l.percent)} label={`${Math.round(l.percent)}%`} mark={80} color={tone} />
      ) : null}
      {!data.money ? <PersonDays data={data} /> : null}
    </UsageCard>
  );
}

/**
 * The agent's note when the person behind its run is at their monthly limit, as the web's, a waiting pill: for that
 * person, "Ask for more" (tinted) and "See my usage", why under it; for anyone else, whose limit it is. Once raised, a
 * decided request's pill.
 */
export function PersonLimitNote({ card }: { card: PersonLimitCard }) {
  const { t, i18n } = useTranslation();
  const { orgId } = useOrg();
  const dir = useDirectory();
  const api = useApi();
  const qc = useQueryClient();
  const toast = useToast();
  const meId = useMeId();
  const [asked, setAsked] = useState(false);
  const [pending, setPending] = useState(false);
  const mine = card.userId === meId;
  const nameOf = (id?: string | null) => (id ? (dir.memberById.get(id)?.name ?? t("channel.unknownPerson")) : "");
  const by = nameOf(card.byUserId);
  const date = formatShortDate(i18n.language, card.renewsAt);
  const ask = async () => {
    setPending(true);
    try {
      await api.orgs.requestMoreUsage(orgId);
      setAsked(true);
      void qc.invalidateQueries({ queryKey: keys.personUsage(orgId, meId ?? "") });
    } catch (error) {
      toast({ title: errorText(t, error), icon: "x" });
    } finally {
      setPending(false);
    }
  };
  const title =
    card.state === "raised"
      ? t(mine ? "peopleUsage.card.raised" : "peopleUsage.card.raisedOther", { name: by })
      : mine
        ? t("peopleUsage.card.title")
        : t("peopleUsage.card.other", { name: nameOf(card.userId) });
  if (card.state === "raised") return <AskDone done words={title} />;
  // Refused, there is nothing left to ask: their month stays, quiet.
  const asks = mine && card.state !== "refused";
  return (
    <AskWaiting
      forMe={asks}
      mark="pause"
      words={title}
      actions={
        mine
          ? [
              asks ? (
                <EventPillAction
                  key="ask"
                  primary
                  label={asked ? t("peopleUsage.card.asked") : t("peopleUsage.card.ask")}
                  loading={pending}
                  disabled={asked}
                  onPress={() => void ask()}
                />
              ) : null,
              <EventPillAction
                key="see"
                label={t("peopleUsage.card.see")}
                // Their own month, where the label says: Uso opened on its people's view.
                onPress={() => router.push({ pathname: "/usage", params: { view: "people" } })}
              />,
            ]
          : null
      }
      below={
        mine ? (
          <EventPillText>
            <Text variant="footnote" tone="muted">
              {card.state === "refused"
                ? t("peopleUsage.card.refused", { name: by, date })
                : t("peopleUsage.card.text", { date })}
            </Text>
          </EventPillText>
        ) : null
      }
    />
  );
}

/** "Aumentar para US$ X este mês" and "Recusar" on a person's request for more (who decides). */
export function UsageLimitActions({ n }: { n: AppNotification }) {
  const { t, i18n } = useTranslation();
  const { orgId } = useOrg();
  const raise = useRaisePersonLimit(orgId);
  const refuse = useRefuseMoreUsage(orgId);
  const toast = useToast();
  const userId = n.source.userId;
  const to = n.latest.raiseToUsd;
  if (n.latest.statusTo !== "request" || !userId || n.doneAt) return null;
  const fail = (e: unknown) => toast({ title: errorText(t, e), icon: "x" });
  return (
    <View style={styles.acts}>
      {to !== undefined ? (
        <Button
          variant="primary"
          size="sm"
          loading={raise.isPending}
          label={t("peopleUsage.actions.raise", { amount: formatUsd(i18n.language, to) })}
          onPress={() => raise.mutate([userId, to], { onError: fail })}
        />
      ) : null}
      <Button
        variant="secondary"
        size="sm"
        loading={refuse.isPending}
        label={t("peopleUsage.actions.refuse")}
        onPress={() => refuse.mutate([userId], { onError: fail })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: 12 },
  tabular: { fontVariant: ["tabular-nums"] },
  acts: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
});
