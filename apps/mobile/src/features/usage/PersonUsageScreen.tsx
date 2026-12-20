import { type PersonUsage, usePersonUsage } from "@agenteschat/client";
import { capitalize, formatMonth } from "@agenteschat/client/lib/format";
import { can } from "@agenteschat/client/lib/permissions";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { useOrg } from "@/providers/org";
import { EmptyState, SkeletonList, Text, useFontScale, useTheme } from "@/ui";
import { useContentWidth } from "@/ui/pane";
import { Gap, SettingsPage } from "../settings/parts";
import { AgentFace } from "../shared/Face";
import { LoadFailed } from "../shared/FirstUse";
import { useDirectory, useMeId } from "../shared/hooks";
import { agentLook } from "../shared/logic";
import { agentTones, compactUsage, monthDays, personValue, visiblePerson } from "./logic";
import { Swatch, UsageCard } from "./parts";
import { UsageDays } from "./UsageDays";

/** The web's per-person day chart, opened from People or a link naming a person. */
export function PersonUsageScreen({ userId }: { userId: string }) {
  const { t, i18n } = useTranslation();
  const { orgId, org } = useOrg();
  const allowed = can(org, "view_usage");
  const person = visiblePerson(userId, useMeId(), allowed);
  const usage = usePersonUsage(orgId, person);
  const data = usage.data;
  const locale = i18n.language;
  return (
    <SettingsPage title={t("peopleUsage.title")} {...(person ? { onRefresh: usage.refetch } : {})}>
      <Gap />
      {!person || (data?.money && !allowed) ? (
        <EmptyState size="inline" title={t("common.notAllowed")} />
      ) : usage.isLoading ? (
        <SkeletonList rows={3} />
      ) : !data ? (
        <LoadFailed onRetry={() => void usage.refetch()} />
      ) : (
        <UsageCard
          icon="person"
          title={data.name}
          {...(data.money && data.estimated
            ? {
                hint: {
                  name: t("common.about", { label: t("usageViews.apiPrice") }),
                  text: t("usageViews.apiPriceHint"),
                },
              }
            : {})}
        >
          <Text variant="subhead" tone="ink2" style={styles.tabular}>
            {`${capitalize(formatMonth(locale, new Date(`${data.since.slice(0, 7)}-15T12:00:00`)), locale)} · ${personValue(t, locale, data, data.total)}`}
          </Text>
          <PersonDays data={data} />
        </UsageCard>
      )}
    </SettingsPage>
  );
}

/** The same chart and legend in Your usage, where every amount is a share. */
export function PersonDays({ data }: { data: PersonUsage }) {
  const { t, i18n } = useTranslation();
  const compact = compactUsage(useContentWidth(), useFontScale());
  const { scheme } = useTheme();
  const dir = useDirectory();
  const month = data.since.slice(0, 7);
  const days = monthDays(month, data.until.slice(0, 10), new Map(data.days.map((d) => [d.date, d.agents])));
  const amount = (n: number) => personValue(t, i18n.language, data, n);
  const agents = data.agents.map((a) => dir.anyAgent(a.agentId));
  const tones = agentTones(
    agents.map((agent) => agentLook(agent).color),
    scheme === "dark",
  );
  const series = data.agents.map((a, i) => ({
    key: a.agentId,
    name: agents[i]?.name ?? t("channel.unknownAgent"),
    color: tones[i],
    amount: a.amount,
  }));
  if (!series.length) return <EmptyState size="inline" title={t("peopleUsage.drawer.noUse")} />;
  return (
    <>
      <Text variant="footnote" tone="muted" accessibilityRole="header" style={styles.bold}>
        {t("peopleUsage.drawer.days")}
      </Text>
      <UsageDays key={month} days={days} series={series} amount={amount} label={t("peopleUsage.drawer.days")} />
      {series.map((s) => (
        <View key={s.key} style={styles.line}>
          <Swatch color={s.color} />
          <AgentFace agentId={s.key} size={24} live={false} />
          <View style={[styles.grow, compact ? styles.stacked : styles.line]}>
            <Text variant="subhead" tone="ink" style={!compact && styles.grow}>
              {s.name}
            </Text>
            <Text variant="footnote" tone="ink2" style={styles.tabular}>
              {amount(s.amount)}
            </Text>
          </View>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  bold: { fontWeight: "600" },
  tabular: { fontVariant: ["tabular-nums"] },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  stacked: { gap: 4 },
});
