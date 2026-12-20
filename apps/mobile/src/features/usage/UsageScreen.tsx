import type { OrgPlanUsage, UsageOverviewPeriod } from "@agenteschat/client";
import {
  keys,
  useApi,
  useComposioUsage,
  usePlanUsage,
  useSettings,
  useUpdateSettings,
  useUsageOverview,
  useUsageReport,
  useWorkspaceUsesApi,
} from "@agenteschat/client";
import { composioUsageText, showsComposioUsage } from "@agenteschat/client/lib/composio";
import { formatPercent, formatShortDate, formatUsd } from "@agenteschat/client/lib/format";
import { can } from "@agenteschat/client/lib/permissions";
import { apiBudgetShare, budgetLevel } from "@agenteschat/client/lib/plan-usage";
import { parseAmount } from "@agenteschat/client/lib/text";
import { gradientOf } from "@agenteschat/ui/agent/engine";
import { useQueryClient } from "@tanstack/react-query";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Keyboard, Platform, StyleSheet, TextInput, View } from "react-native";
import { KeyboardAwareScrollView, type KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useOrg } from "@/providers/org";
import {
  Button,
  fieldText,
  MEDIA_ROW,
  MediaRow,
  RefreshControl,
  RowPressable,
  Segmented,
  SkeletonList,
  Text,
  useFontScale,
  useTheme,
  useToast,
} from "@/ui";
import { DRAG_DISMISS, KeyboardBar, TOOLBAR_HEIGHT } from "@/ui/auth/AuthScaffold";
import { NavBarScrim, useScrolledBar } from "@/ui/navigation";
import { useContentWidth, usePane } from "@/ui/pane";
import { usePersonalView } from "../settings/hooks";
import { AgentFace } from "../shared/Face";
import { LoadFailed } from "../shared/FirstUse";
import { useColors, useDirectory, useErrorToast, useMeId, usePullRefresh } from "../shared/hooks";
import { agentLook } from "../shared/logic";
import { PushedHeader } from "../shared/parts";
import { compactUsage, restOffset } from "./logic";
import { UsageOverviewCards } from "./overview";
import { Meter, openAgentUsage, UsageCard, useUsageLink } from "./parts";
import { MyUsageCard, PeopleList } from "./people";

/*
 * Uso, as the web's Configurações › IA e uso › Uso (ADR 0063, 0296): every account or one, whether the agents' AI
 * lasts until it renews and how much was used (`UsageOverviewCards`), then what bills per use (the API per agent, its spend by kind, the default
 * budget), only once the workspace uses the API (`workspaceUsesApi`), and Composio's calls; then each person's month.
 * Money only where the server sent it. The plan accounts, each with its agents' parts of its windows
 * (`UsageAccountScreen`), are on the AI accounts screen.
 */

export function UsageScreen({ initialView = "summary" }: { initialView?: "summary" | "people" }) {
  const { t, i18n } = useTranslation();
  const { orgId, org } = useOrg();
  const { solo } = usePersonalView();
  const accountsLink = useUsageLink("/ai-accounts");
  const meId = useMeId();
  const qc = useQueryClient();
  const api = useApi();
  const c = useColors();
  const compact = compactUsage(useContentWidth(), useFontScale());
  const insets = useSafeAreaInsets();
  const usage = usePlanUsage(orgId);
  const data = usage.data;
  const allowed = can(org, "view_usage");
  const usesApi = useWorkspaceUsesApi(orgId);
  const report = useUsageReport(orgId, allowed && usesApi);
  // Calls, not money: every member sees them (ADR 0107 §7).
  const composio = useComposioUsage(orgId);
  // Looking at the plans: their usage is looked up again (it comes back as `machine.updated`).
  useEffect(() => {
    void api.machines.refreshAccountUsage(orgId).catch(() => undefined);
  }, [api, orgId]);
  // Uso › Pessoas (ADR 0141): each person's month for who sees money, else one's own.
  const [view, setView] = useState<"summary" | "people">(initialView);
  // Uso opens on the overview (ADR 0296): every account, this month; one account picked at its top or from its row.
  const [period, setPeriod] = useState<UsageOverviewPeriod>("month");
  const [account, setAccount] = useState<string | null>(null);
  const overview = useUsageOverview(orgId, period, account);
  const scroll = useRef<KeyboardAwareScrollViewRef>(null);
  const pane = usePane() !== null;
  // Where the page rests at its top: picked from its row down the page, an account's view shows from its start.
  const rest = restOffset(Platform.OS === "ios", pane, useContext(HeaderHeightContext) ?? 0);
  const { reducedMotion } = useTheme();
  const pickAccount = useCallback(
    (key: string | null, top?: boolean) => {
      setAccount(key);
      if (top) scroll.current?.scrollTo({ y: rest, animated: !reducedMotion });
    },
    [rest, reducedMotion],
  );
  // Refresh the visible tab. Only the accounts screen needs the viewer's own logins.
  const pull = usePullRefresh(() => {
    if (view === "people") {
      return qc.refetchQueries({
        queryKey: allowed ? keys.peopleUsage(orgId) : keys.personUsage(orgId, meId ?? ""),
        type: "active",
      });
    }
    void api.machines.refreshAccountUsage(orgId).catch(() => undefined);
    return Promise.allSettled([
      overview.refetch(),
      ...(usesApi ? [usage.refetch()] : []),
      composio.refetch(),
      ...(allowed && usesApi ? [report.refetch()] : []),
    ]);
  });
  // Android's bar takes the bars' tone once the page scrolls under it; in a pane (ADR 0212) the bar is the pane's.
  const onScroll = useScrolledBar(usePane() === null);
  return (
    <View style={[styles.screen, { backgroundColor: c.grouped }]}>
      <PushedHeader title={t("settings.section.usage")} {...accountsLink} solid={false} grouped />
      {/* The default budget's field: Salvar takes the first tap, and the field scrolls clear of the keyboard and its
          bar on both systems (with the keyboard library's provider on, Android no longer resizes the window). */}
      <KeyboardAwareScrollView
        ref={scroll}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        // A drag down the page takes the number pad with it, as every page with a field (as the drag starts on
        // Android, which has no "interactive").
        keyboardDismissMode={DRAG_DISMISS}
        bottomOffset={TOOLBAR_HEIGHT + 24}
        extraKeyboardSpace={TOOLBAR_HEIGHT}
        {...(onScroll ? { onScroll } : {})}
        refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
        contentContainerStyle={[styles.in, { paddingBottom: insets.bottom + 24 }]}
      >
        {!solo || initialView === "people" ? (
          <Segmented
            wide
            size="page"
            value={view}
            onChange={(v) => setView(v === "people" ? "people" : "summary")}
            items={[
              { key: "summary", label: t("aiHub.usageTab") },
              { key: "people", label: allowed ? t("peopleUsage.tabs.people") : t("peopleUsage.tabs.mine") },
            ]}
          />
        ) : null}
        {/* Mount the plots at full opacity. An entering animation interrupted by the first layout can hide them. */}
        {view === "people" ? (
          allowed ? (
            <PeopleList />
          ) : (
            <MyUsageCard />
          )
        ) : overview.data ? (
          <UsageOverviewCards
            view={overview.data}
            busy={overview.isPlaceholderData}
            period={period}
            onPeriod={setPeriod}
            account={account}
            onAccount={pickAccount}
          />
        ) : overview.isLoading ? (
          <SkeletonList rows={3} />
        ) : (
          <LoadFailed onRetry={() => void overview.refetch()} />
        )}
        {view === "summary" ? (
          <>
            {usesApi ? <ApiCard data={data} /> : null}
            {composio.data && showsComposioUsage(composio.data) ? (
              <UsageCard icon="chart" title={composioUsageText(t, i18n.language, composio.data)}>
                {null}
              </UsageCard>
            ) : null}
          </>
        ) : null}
        {view === "summary" && allowed && usesApi && report.data ? (
          <UsageCard icon="chart" title={t("settings.usageTitle")}>
            <Text variant="small" tone="muted">
              {t("settings.usageTotal", {
                amount: formatUsd(i18n.language, report.data.totalUsd),
                since: formatShortDate(i18n.language, report.data.since),
              })}
            </Text>
            <View>
              {report.data.byKind.map((k, i) => (
                <View
                  key={k.kind}
                  style={[
                    styles.kind,
                    !compact && styles.inline,
                    i > 0 && { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth },
                  ]}
                >
                  <Text variant="subhead" tone="ink" style={!compact && styles.grow}>
                    {t(`settings.kinds.${k.kind}`)}
                  </Text>
                  <View style={[styles.inline, compact && styles.wrap]}>
                    <Text variant="small" tone="muted" style={styles.tabular}>
                      {t("settings.usageCalls", { count: k.calls })}
                    </Text>
                    <Text variant="subhead" tone="ink2" style={[styles.tabular, !compact && styles.amount]}>
                      {formatUsd(i18n.language, k.costUsd)}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </UsageCard>
        ) : null}
        {view === "summary" && allowed && usesApi ? <DefaultBudgetCard /> : null}
      </KeyboardAwareScrollView>
      <NavBarScrim color={c.grouped} />
      {/* iOS's number pad has no return key: Done over it closes it. Android's has its own done key. */}
      <KeyboardBar arrows={false} />
    </View>
  );
}

/**
 * The API per agent this month (the web's card): each one's share of its budget in bold at the end of its line, amber
 * from the gateway's warning and red at the stop (`budgetLevel`), the bar in the agent's colour under it and the money
 * where the server sent it. What the bar is goes behind the title's ⓘ.
 */
function ApiCard({ data }: { data: OrgPlanUsage | undefined }) {
  const { t, i18n } = useTranslation();
  const dir = useDirectory();
  const { colors: c, scheme } = useTheme();
  if (!data?.api.length) return null;
  const title = t("usageViews.api.title");
  return (
    <UsageCard
      icon="lock"
      title={title}
      hint={{ name: t("common.about", { label: title }), text: t("usageViews.api.hint") }}
    >
      <View>
        {data.api.map((a, i) => {
          const agent = dir.anyAgent(a.agentId);
          const name = agent?.name ?? a.name;
          const percent = apiBudgetShare(a);
          const [light, deep] = gradientOf(agentLook(agent).color);
          return (
            <RowPressable
              hold
              key={a.agentId}
              onPress={() => openAgentUsage(a.agentId)}
              accessibilityRole="button"
              style={[styles.api, i > 0 && { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth }]}
            >
              {/* The face on the name's line, the bar and the money under them at the row's width. */}
              <MediaRow
                size="row"
                face={<AgentFace agentId={a.agentId} size={MEDIA_ROW.row.face} live={false} />}
                name={name}
                end={
                  <Text
                    variant="subhead"
                    style={[styles.bold, styles.tabular, { color: c[BUDGET_TONE[budgetLevel(percent) ?? "ok"]] }]}
                  >
                    {formatPercent(i18n.language, percent)}
                  </Text>
                }
              >
                <Meter
                  value={Math.min(100, percent)}
                  label={t("settings.usageAgentMeter", { name })}
                  color={scheme === "dark" ? light : deep}
                />
                {a.costUsd !== undefined && a.budgetUsd !== undefined ? (
                  <Text variant="small" tone="muted" style={styles.tabular}>
                    {t("settings.usageAgentLine", {
                      spent: formatUsd(i18n.language, a.costUsd),
                      budget: formatUsd(i18n.language, a.budgetUsd),
                    })}
                  </Text>
                ) : null}
              </MediaRow>
            </RowPressable>
          );
        })}
      </View>
    </UsageCard>
  );
}

/** A budget's share in the plan meters' tones: ink, amber near the stop, red at it. */
const BUDGET_TONE = { ok: "ink", almost: "warn", over: "danger" } as const;

/** The budget of every agent without its own (the web's card); members only ever see percentages of it. */
function DefaultBudgetCard() {
  const { t, i18n } = useTranslation();
  const { orgId, org } = useOrg();
  const settings = useSettings(orgId);
  const update = useUpdateSettings(orgId);
  const toast = useToast();
  const failed = useErrorToast();
  const { colors: c, shadows } = useTheme();
  const editable = can(org, "configure");
  const saved = settings.data?.defaultAgentBudgetUsd;
  const number = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language]);
  // What the person typed, until it saves; the saved amount otherwise. A refusal keeps what they typed.
  const [typed, setTyped] = useState<string | null>(null);
  const value = typed ?? (saved === undefined ? "" : number.format(saved));
  const amount = parseAmount(value);
  const invalid = value.trim() !== "" && !(amount > 0);
  const dirty = saved !== undefined && amount > 0 && amount !== saved;
  const save = () => {
    if (!dirty || update.isPending) return;
    // The number pad has no return key of its own: saving puts it away.
    Keyboard.dismiss();
    update.mutate(
      { defaultAgentBudgetUsd: amount },
      {
        onSuccess: () => {
          setTyped(null);
          toast({ title: t("settings.defaultBudgetSaved"), icon: "check" });
        },
        onError: failed,
      },
    );
  };
  return (
    <UsageCard icon="lock" title={t("settings.defaultBudgetTitle")}>
      <View style={styles.budget}>
        <Text variant="small" tone="ink2" style={styles.bold}>
          {t("settings.defaultBudget")}
        </Text>
        <TextInput
          value={value}
          onChangeText={setTyped}
          keyboardType="decimal-pad"
          returnKeyType="done"
          editable={editable && saved !== undefined}
          accessibilityLabel={t("settings.defaultBudget")}
          style={[styles.input, { color: c.ink, backgroundColor: c.bg, boxShadow: `${shadows.e1}, ${shadows.top}` }]}
        />
        <Text variant="small" tone={invalid ? "danger" : "muted"}>
          {invalid ? t("agent.budgetInvalid") : t("settings.defaultBudgetHelp")}
        </Text>
        {editable ? (
          <View style={styles.start}>
            <Button
              size="sm"
              variant="primary"
              label={t("common.save")}
              disabled={!dirty}
              loading={update.isPending}
              onPress={save}
            />
          </View>
        ) : null}
      </View>
    </UsageCard>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  in: { paddingHorizontal: 16, paddingTop: 8, gap: 16 },
  grow: { flex: 1, minWidth: 0 },
  bold: { fontWeight: "600" },
  tabular: { fontVariant: ["tabular-nums"] },
  // Narrower than the web's row: the tokens and the budget's share on one line under the name, the spend under it.
  api: { paddingVertical: 10 },
  kind: { gap: 4, paddingVertical: 12 },
  inline: { flexDirection: "row", alignItems: "center", gap: 8 },
  wrap: { flexWrap: "wrap", justifyContent: "space-between", rowGap: 4 },
  amount: { minWidth: 64, textAlign: "right" },
  budget: { gap: 6 },
  input: { minHeight: 46, borderRadius: 13, paddingHorizontal: 14, paddingVertical: 10, ...fieldText("body") },
  start: { alignSelf: "flex-start", marginTop: 4 },
});
