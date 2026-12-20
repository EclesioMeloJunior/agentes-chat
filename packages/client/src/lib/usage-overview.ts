import {
  limitWindow,
  modelQuota,
  type PlanLevel,
  planLevel,
  planLine,
  planState,
  planWindows,
  windowReadAt,
} from "@agenteschat/ui/plan-state";
import type { TFunction } from "i18next";
import type {
  PlanAccountInfo,
  UsageOutlook,
  UsageOverview,
  UsageOverviewPeriod,
  UsageOverviewSource,
} from "../api/types";
import { CLI_OF_BRAIN, CLI_PROGRAMS } from "./activity";
import {
  dateFormat,
  daysBetween,
  formatMonth,
  formatPercent,
  formatShortDate,
  formatTime,
  formatUsd,
  joinNames,
  numberFormat,
  upcomingAt,
} from "./format";
import { accountName, brandOf, loginsText, notSharedText, planMeterText, SHARES_SHOWN } from "./plan-usage";
import { planName } from "./plans";
import { norm } from "./tool-review";

/*
 * Configurações › IA e uso › Uso (ADR 0296), shared by the web and the phone: the outlook in words, the chart's days
 * and series, and the lines under the period's number. The server sends numbers; every word is here.
 */

const DAY = 86_400_000;
const HOUR = 3_600_000;

/**
 * A model as Uso names it: the catalog's or a plan's name without its maker's (the logo beside it says it), a computer
 * brain that reported none by its program's name ("OpenCode"), else as written.
 */
export const modelName = (m: { key: string; label: string | null }) =>
  m.label?.replace(/^Claude\s+/i, "") ?? CLI_PROGRAMS[CLI_OF_BRAIN[m.key] ?? m.key] ?? m.key;

/** The chart's series key for the models past the biggest ones. */
export const OTHER_MODELS = "other";
/** The two summaries show as many rows as the chart has room for series. */
const OVERVIEW_ROWS = 5;

export type OverviewModel = UsageOverview["models"][number] & { name: string };
export type OverviewPart = OverviewModel | UsageOverview["agents"][number];

/** The full model list keeps the chart legend's names, including those grouped under "Other". */
const namedModel = (m: UsageOverview["models"][number]): OverviewModel => ({ ...m, name: modelName(m) });

/** The models as the chart and its list show them: the biggest, then the rest as one ("Outros modelos"). */
export function overviewModels(t: TFunction, models: UsageOverview["models"]): OverviewModel[] {
  if (models.length <= OVERVIEW_ROWS) return models.map(namedModel);
  const rest = models.slice(OVERVIEW_ROWS - 1);
  const priced = rest.filter((m) => m.usd !== undefined && m.usd !== null);
  return [
    ...models.slice(0, OVERVIEW_ROWS - 1).map(namedModel),
    {
      key: OTHER_MODELS,
      label: null,
      name: t("usageOverview.otherModels", { count: rest.length }),
      provider: "",
      tokens: rest.reduce((s, m) => s + m.tokens, 0),
      ...(rest.some((m) => m.usd !== undefined)
        ? {
            usd: priced.length > 0 ? priced.reduce((s, m) => s + (m.usd ?? 0), 0) : null,
            estimate: rest.some((m) => m.estimate),
          }
        : {}),
    },
  ];
}

export interface OverviewList {
  kind: "model" | "agent";
  title: string;
  search: string;
  rows: OverviewPart[];
  all: OverviewPart[];
}

/** The chart keeps its legend. Opening a list shows each entry separately, in the server's order. */
export function overviewLists(t: TFunction, { models, agents }: Pick<UsageOverview, "models" | "agents">) {
  const legend = overviewModels(t, models);
  return {
    models: {
      kind: "model",
      title: t("usageOverview.byModel"),
      search: t("models.search"),
      rows: legend,
      all: models.length > legend.length ? models.map(namedModel) : legend,
    },
    agents: {
      kind: "agent",
      title: t("usageOverview.byAgent"),
      search: t("agentPicker.search"),
      rows: agents.slice(0, OVERVIEW_ROWS),
      all: agents,
    },
  } satisfies Record<"models" | "agents", OverviewList>;
}

/** Like the agent picker, offer search from seven entries on. Filtering never changes the period's shares. */
export function overviewMatches(list: OverviewList, query: string) {
  const searchable = list.all.length >= 7;
  const search = searchable ? norm(query.trim()) : "";
  if (!search) return { searchable, rows: list.all };
  const words = search.split(/\s+/);
  const rows = list.all.filter((part) => {
    const text = norm("key" in part ? `${part.label ?? part.name} ${part.key} ${part.provider}` : part.name);
    return words.every((word) => text.includes(word));
  });
  return { searchable, rows };
}

export interface OverviewDay {
  date: string;
  /** Tokens by series key. */
  parts: Record<string, number>;
  total: number;
  today: boolean;
  /** Still to come this month: `total` is the day's usual at this pace. */
  ahead: boolean;
  weekend: boolean;
}

const isWeekend = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
};
const mean = (values: number[]) => (values.length > 0 ? values.reduce((s, v) => s + v, 0) / values.length : null);

/**
 * The chart's days: each one's tokens by series (the models, or with `by` the accounts, past the shown ones as
 * `other`), then this month's days still to come at the usual of a weekday or a weekend day so far. `average`: a whole
 * weekday's, for its line (null before the first one ends).
 */
export function overviewDays(
  view: Pick<UsageOverview, "period" | "days" | "to" | "today">,
  series: readonly string[],
  by: "models" | "sources" = "models",
) {
  const shown = new Set(series);
  // The server caps `today` at the end of a finished period. Its last day is complete, too.
  const partial = view.period === "lastMonth" ? null : view.today;
  const days: OverviewDay[] = view.days.map((d) => {
    const parts: Record<string, number> = {};
    let total = 0;
    for (const [key, n] of Object.entries(by === "sources" ? (d.sources ?? {}) : d.tokens)) {
      const k = shown.has(key) ? key : OTHER_MODELS;
      parts[k] = (parts[k] ?? 0) + n;
      total += n;
    }
    return { date: d.date, parts, total, today: d.date === partial, ahead: false, weekend: isWeekend(d.date) };
  });
  // Today isn't over: it would pull the usual down.
  const whole = days.filter((d) => !d.today);
  const average = mean(whole.filter((d) => !d.weekend).map((d) => d.total));
  const weekendUsual = mean(whole.filter((d) => d.weekend).map((d) => d.total));
  const last = days.at(-1)?.date;
  if (last) {
    for (let t = Date.parse(`${last}T00:00:00Z`) + DAY; t <= Date.parse(`${view.to}T00:00:00Z`); t += DAY) {
      const date = new Date(t).toISOString().slice(0, 10);
      const weekend = isWeekend(date);
      const usual = (weekend ? weekendUsual : average) ?? 0;
      days.push({ date, parts: {}, total: usual, today: false, ahead: true, weekend });
    }
  }
  return { days, average };
}

/** Dollars as Uso writes them: whole from US$ 100 ("US$ 526"), with cents under it. */
export const usdText = (locale: string, usd: number) =>
  Math.abs(usd) >= 100
    ? numberFormat(locale, {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
        minimumFractionDigits: 0,
      }).format(usd)
    : formatUsd(locale, usd);

/** A list row's line under its name: its share of the period, and what it cost ("≈" when part is a plan's estimate). */
export function partLine(
  locale: string,
  part: { tokens: number; usd?: number | null; estimate?: boolean },
  total: number,
) {
  const share = formatPercent(locale, total > 0 ? (part.tokens / total) * 100 : 0);
  if (part.usd === undefined || part.usd === null) return share;
  return `${share} · ${part.estimate ? "≈ " : ""}${usdText(locale, part.usd)}`;
}

/** The period's number in words after it: "tokens em dezembro", "tokens nos últimos 7 dias". */
export function totalUnit(t: TFunction, locale: string, view: Pick<UsageOverview, "period" | "from">) {
  const month = formatMonth(locale, new Date(`${view.from}T12:00:00Z`));
  return t(`usageOverview.total.${view.period}`, { month });
}

/** "1.284 respostas · 18% a mais que nos mesmos dias de novembro": the period's answers and how it compares. */
export function totalLine(t: TFunction, locale: string, view: UsageOverview) {
  const parts = [
    t("usageOverview.responses", { count: view.responses, n: numberFormat(locale).format(view.responses) }),
  ];
  if (view.before !== null && view.before > 0) {
    const change = ((view.tokens - view.before) / view.before) * 100;
    const than = compareWith(t, locale, view.period, view.from);
    parts.push(
      Math.abs(change) < 1
        ? t("usageOverview.change.same", { than })
        : t(change > 0 ? "usageOverview.change.more" : "usageOverview.change.less", {
            percent: formatPercent(locale, Math.abs(change)),
            than,
          }),
    );
  }
  return parts.join(" · ");
}

function compareWith(t: TFunction, locale: string, period: UsageOverviewPeriod, from: string) {
  const start = new Date(`${from}T12:00:00Z`);
  const before = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 15));
  return t(`usageOverview.than.${period}`, { month: formatMonth(locale, before) });
}

/** What the period cost, for who sees money: what the API keys charged, and the plans' use at the API's price. */
export function costLine(t: TFunction, locale: string, view: UsageOverview) {
  if (view.usd === undefined || view.usd === null) return null;
  const billed = view.billedUsd ?? 0;
  const onPlans = view.usd - billed;
  if (onPlans < 0.005) return billed > 0 ? t("usageOverview.cost.billed", { billed: usdText(locale, billed) }) : null;
  const total = `≈ ${usdText(locale, view.usd)}`;
  return billed > 0
    ? t("usageOverview.cost.mixed", { total, billed: usdText(locale, billed) })
    : t("usageOverview.cost.plans", { total });
}

/** Of everything the models read, the part that came from the cache (0–100); null when they read nothing. */
export function cacheShare(kinds: UsageOverview["kinds"]) {
  const read = kinds.input + kinds.cacheRead + kinds.cacheWrite;
  return read > 0 ? (kinds.cacheRead / read) * 100 : null;
}

// ── The outlook ──────────────────────────────────────────────────────────────

/** "hoje", "amanhã", "sábado", "em 24 de dez.": the day something happens, to say after a verb. */
export function dayWord(t: TFunction, locale: string, iso: string, now = new Date()) {
  const days = -daysBetween(iso, now);
  if (days <= 0) return t("usageOverview.day.today");
  if (days === 1) return t("usageOverview.day.tomorrow");
  if (days < 7)
    return t("usageOverview.day.weekday", { day: dateFormat(locale, { weekday: "long" }).format(new Date(iso)) });
  return t("usageOverview.day.date", { date: formatShortDate(locale, iso) });
}

/** The nearest hour, for "por volta das 23:00": a pace is no more exact than that. */
export const roundHour = (ms: number) => Math.round(ms / HOUR) * HOUR;

/** "2 dias e 15 h", "15 h", "40 min": how long before something. */
export function leftText(t: TFunction, ms: number) {
  if (ms < HOUR) return t("format.inMinutes", { count: Math.max(1, Math.round(ms / 60_000)) });
  const hours = Math.round(ms / HOUR);
  if (hours < 24) return t("format.inHours", { count: hours });
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest === 0
    ? t("format.inDays", { count: days })
    : t("usageOverview.daysHours", {
        days: t("format.inDays", { count: days }),
        hours: t("format.inHours", { count: rest }),
      });
}

export interface OutlookWords {
  /** It reaches its limit before it renews. */
  short: boolean;
  /** It is at its limit now ("No limite"), not only on its way there ("Vai faltar"). */
  at: boolean;
  state: string;
  verdict: string;
  why: string[];
}

/**
 * The outlook in words: the state ("No limite", "Vai faltar", "Tudo certo"), the answer, and why. `plans`: how many plan accounts
 * the agents think with now ("Os planos aguentam" for more than one).
 */
export function outlookWords(
  t: TFunction,
  locale: string,
  o: UsageOutlook,
  plans: number,
  now = new Date(),
): OutlookWords {
  const reached = o.used >= 100;
  const state = t(
    reached ? "usageOverview.state.at" : o.short ? "usageOverview.state.short" : "usageOverview.state.ok",
  );
  const renew = upcomingAt(t, locale, o.end, now);
  const names = o.agents.map((a) => a.name).filter(Boolean);
  if (o.kind === "plan" && o.account) {
    const name = accountName(t, o.account);
    const agents =
      names.length > 0 ? [t("usageOverview.why.agents", { count: names.length, names: joinNames(names, t) })] : [];
    if (o.short && o.full) {
      const full = Date.parse(o.full);
      if (full <= now.getTime() + 60_000)
        return {
          short: true,
          at: reached,
          state,
          verdict: t("usageOverview.verdict.planAt", { name, renew }),
          why: agents,
        };
      // The day and the hour of one instant: 23:40 on Friday is "sábado, por volta das 00:00".
      const when = new Date(roundHour(full)).toISOString();
      return {
        short: true,
        at: reached,
        state,
        verdict: t("usageOverview.verdict.planShort", {
          name,
          day: dayWord(t, locale, when, now),
          time: formatTime(locale, when),
        }),
        why: [t("usageOverview.why.planShort", { left: leftText(t, Date.parse(o.end) - full), renew }), ...agents],
      };
    }
    return {
      short: false,
      at: reached,
      state,
      verdict: plans > 1 ? t("usageOverview.verdict.plansOk") : t("usageOverview.verdict.planOk", { name }),
      why: [t("usageOverview.why.planOk", { name, percent: formatPercent(locale, Math.round(o.ends)), renew })],
    };
  }
  // The API's budget months are UTC's (`budgetPeriodOf`): behind UTC, 1 Dec 00:00 is still 30 Nov on the clock.
  const month = dateFormat(locale, { month: "long", timeZone: "UTC" }).format(new Date(o.start));
  const money = o.budgetUsd !== undefined && o.spentUsd !== undefined;
  if (o.short && o.full)
    return {
      short: true,
      at: reached,
      state,
      verdict: t("usageOverview.verdict.apiShort", { day: dayWord(t, locale, o.full, now) }),
      why: [
        money
          ? t("usageOverview.why.apiSpent", {
              spent: usdText(locale, o.spentUsd ?? 0),
              budget: usdText(locale, o.budgetUsd ?? 0),
            })
          : t("usageOverview.why.apiPercent", { percent: formatPercent(locale, o.used) }),
      ],
    };
  return {
    short: false,
    at: reached,
    state,
    verdict: money
      ? t("usageOverview.verdict.apiOkMoney", { month, amount: usdText(locale, ((o.budgetUsd ?? 0) * o.ends) / 100) })
      : t("usageOverview.verdict.apiOk", { month, percent: formatPercent(locale, Math.round(o.ends)) }),
    why: money ? [t("usageOverview.why.apiBudget", { budget: usdText(locale, o.budgetUsd ?? 0) })] : [],
  };
}

/** A label along the chart's time. */
export interface BurnLabel {
  /** Where it sits: a day's name in the middle of its part of the window, a date on its line. */
  at: number;
  label: string;
  /** The day it names holds now. */
  today: boolean;
}

/** Up to a week and a day, the chart's time is days; past that, weeks. */
const DAYS_SHOWN = 8 * DAY;

/**
 * The midnights of the chart's time (the API's in UTC, as its budget counts them; a plan's on the reader's clock), and
 * the lines it draws: each midnight over a week, else every seventh before its last day.
 */
function burnTime(o: Pick<UsageOutlook, "start" | "end"> & { kind?: string }) {
  const start = Date.parse(o.start);
  const end = Date.parse(o.end);
  const utc = o.kind === "api";
  const next = (ms: number) => {
    const d = new Date(ms);
    return utc
      ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
      : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  };
  const midnights: number[] = [];
  for (let at = next(start - 1); at < end; at = next(at)) midnights.push(at);
  const days = end - start <= DAYS_SHOWN;
  const weeks = days ? [] : midnights.filter((m, i) => i % 7 === 0 && m < end - DAY);
  const lines = (days ? midnights : weeks).filter((m) => m > start);
  return { start, end, utc, days, weeks, lines };
}

/**
 * The chart's time: a line at each midnight and each day's name in the middle of its part of the window over a week
 * (a day with less than half of it in the window has no room for one), else a line every seventh midnight with its
 * date where the month changes and its number after ("1 dez.", "8", "15"). The API's month in UTC's days, as its
 * budget counts them; a plan's window on the reader's clock.
 */
export function burnAxis(
  locale: string,
  o: Pick<UsageOutlook, "start" | "end"> & { kind?: string },
  now = Date.now(),
): { lines: number[]; labels: BurnLabel[] } {
  const { start, end, utc, days, weeks, lines } = burnTime(o);
  const timeZone = utc ? "UTC" : undefined;
  const zone = timeZone ? { timeZone } : {};
  if (days) {
    const weekday = dateFormat(locale, { weekday: "short", ...zone });
    const bounds = [start, ...lines, end];
    const labels = bounds.slice(0, -1).flatMap((from, i) => {
      const to = bounds[i + 1] ?? end;
      if (to - from < DAY / 2) return [];
      const label = weekday.format(new Date(from)).replace(/\.$/, "");
      return [{ at: (from + to) / 2, label, today: from <= now && now < to }];
    });
    return { lines, labels };
  }
  const number = dateFormat(locale, { day: "numeric", ...zone });
  const monthOf = (ms: number) => (utc ? new Date(ms).getUTCMonth() : new Date(ms).getMonth());
  let month = -1;
  const labels = weeks.map((at) => {
    const date = new Date(at);
    const label =
      monthOf(at) === month ? number.format(date) : formatShortDate(locale, date.toISOString(), false, timeZone);
    month = monthOf(at);
    return { at, label, today: false };
  });
  return { lines, labels };
}

/** A bar of the outlook's chart: a stretch between two of its lines, and how much of the limit each agent used in it. */
export interface BurnBar {
  from: number;
  to: number;
  /** A day over a week, a week past that. */
  span: "day" | "week";
  /** In the order of the outlook's `parts` (biggest first), so each agent keeps its place in every bar. */
  parts: { agentId: string; name: string; percent: number }[];
  /** What the agents the outlook doesn't name used in it. */
  others: number;
  total: number;
  /** Now is in it: still going. */
  now: boolean;
}

/**
 * The chart's bars, one per stretch between its lines (a day over a week, else a week) up to now, each with who used
 * how much of the limit in it (`steps`), so a day's bar is how far the line rose that day. None from an older server.
 */
export function burnBars(
  o: Pick<UsageOutlook, "start" | "end" | "kind" | "steps" | "parts">,
  now = Date.now(),
): BurnBar[] {
  const steps = o.steps ?? [];
  if (steps.length === 0) return [];
  const { start, end, days, lines } = burnTime(o);
  const edges = [start, ...lines, end];
  const stretches = edges
    .slice(0, -1)
    .map((from, i) => ({ from, to: edges[i + 1] ?? end, sums: new Map<string, number>(), others: 0 }))
    .filter((b) => b.from <= now);
  const last = stretches.at(-1);
  if (!last) return [];
  for (const step of steps) {
    const at = Date.parse(step.at);
    // An hour that began before the window did counts in its first stretch.
    const bar = stretches.find((b) => at < b.to) ?? last;
    for (const [id, percent] of Object.entries(step.agents)) bar.sums.set(id, (bar.sums.get(id) ?? 0) + percent);
    bar.others += step.others ?? 0;
  }
  const named = o.parts ?? [];
  const place = new Map(named.map((p, i) => [p.agentId, i]));
  return stretches.map(({ from, to, sums, others }) => {
    const parts = [...sums]
      .sort(([a], [b]) => (place.get(a) ?? named.length) - (place.get(b) ?? named.length))
      .map(([agentId, percent]) => ({ agentId, name: named[place.get(agentId) ?? -1]?.name ?? "", percent }));
    return {
      from,
      to,
      span: days ? ("day" as const) : ("week" as const),
      parts,
      others,
      total: parts.reduce((s, p) => s + p.percent, 0) + others,
      now: from <= now && now < to,
    };
  });
}

/**
 * A bar's words for the chart's tip: its stretch and how much it added ("sáb: +21%", "1 – 7 de dez.: +23%"), then
 * its biggest three agents ("Clara 9%"), the rest folded as Uso folds them ("+2 agentes · 3%", `whoElse`).
 */
export function barWords(t: TFunction, locale: string, o: Pick<UsageOutlook, "kind" | "budgetUsd">, bar: BurnBar) {
  const timeZone = o.kind === "api" ? "UTC" : undefined;
  const when =
    bar.span === "day"
      ? dateFormat(locale, { weekday: "long", timeZone }).format(new Date(bar.from))
      : dateFormat(locale, { day: "numeric", month: "short", timeZone }).formatRange(
          new Date(bar.from),
          new Date(bar.to - 1),
        );
  const shown = bar.parts.slice(0, 3);
  const rest = bar.total - shown.reduce((s, p) => s + p.percent, 0);
  const folded = whoElse(t, locale, {
    shown,
    more: bar.parts.length - shown.length,
    rest: rest >= 0.05 ? rest : 0,
  });
  return {
    head: t("usageOverview.chart.added", { when, value: burnValue(locale, o, bar.total, true) }),
    parts: shown.map((p) => ({
      agentId: p.agentId,
      text: `${p.name || t("channel.unknownAgent")} ${burnValue(locale, o, p.percent, true)}`,
    })),
    rest: folded,
  };
}

/**
 * When the window reached its limit, or reaches it at this pace: its first point at the limit, now while it is there,
 * else `full`. Null while it lasts until it renews.
 */
export function limitFrom(o: Pick<UsageOutlook, "points" | "used" | "full">): number | null {
  const hit = o.points.find((p) => p.percent >= 100);
  if (hit) return Date.parse(hit.at);
  const last = o.points.at(-1);
  if (o.used >= 100 && last) return Date.parse(last.at);
  return o.full ? Date.parse(o.full) : null;
}

/**
 * A value on the chart: a percent of the limit, or on the API with money the dollars of the budgets it stands for.
 * `fine`: a part of a day or a week, as Uso's lists say one ("6,3%", "<1%"), never rounded to a whole point.
 */
export function burnValue(locale: string, o: Pick<UsageOutlook, "kind" | "budgetUsd">, percent: number, fine = false) {
  if (o.kind === "api" && o.budgetUsd !== undefined) return usdText(locale, (o.budgetUsd * percent) / 100);
  return formatPercent(locale, fine ? percent : Math.round(percent));
}

/**
 * The labels of the chart's limit line, its "now" point and its end: when it renews while at the limit ("renova seg
 * 20:00"), else where the dashed line ends, when it reaches the limit ("sáb ~00:00", the day and the hour of one
 * instant) or where it ends at this pace ("~72%"). `atLimit`: it is at the limit now, so no dashed line goes on.
 */
export function burnLabels(t: TFunction, locale: string, o: UsageOutlook, now = new Date()) {
  const limit =
    o.kind === "plan"
      ? t("usageOverview.chart.limit")
      : o.budgetUsd !== undefined
        ? t("usageOverview.chart.budgetMoney", { amount: usdText(locale, o.budgetUsd) })
        : t("usageOverview.chart.budget");
  const atLimit = o.used >= 100;
  const full = o.full ? new Date(roundHour(Date.parse(o.full))).toISOString() : null;
  const end = atLimit
    ? t("usageOverview.chart.renews", { when: upcomingAt(t, locale, o.end, now) })
    : o.short && full
      ? `${dateFormat(locale, { weekday: "short" }).format(new Date(full)).replace(/\.$/, "")} ~${formatTime(locale, full)}`
      : `~${burnValue(locale, o, o.ends)}`;
  return { limit, now: t("usageOverview.chart.now", { value: burnValue(locale, o, o.used) }), end, atLimit };
}

type Part = { agentId: string; name: string; percent: number };

/**
 * Who used a window so far, as Uso lists them: the biggest parts (as many as Contas de IA's lists show; a single one
 * left over shows as itself), then `more` folded with what they and agents the viewer doesn't see used (`rest`).
 */
export function whoUsed(parts: readonly Part[] | null | undefined, used: number) {
  const all = (parts ?? []).filter((p) => p.percent > 0).sort((a, b) => b.percent - a.percent);
  const shown = all.length > SHARES_SHOWN + 1 ? all.slice(0, SHARES_SHOWN) : all;
  const rest = Math.max(0, used - shown.reduce((sum, p) => sum + p.percent, 0));
  return { shown, more: all.length - shown.length, rest: rest >= 1 ? rest : 0 };
}

/** The folded parts' words: "+3 agentes · 5%", or "outros agentes · 5%" for those the viewer doesn't see. */
export function whoElse(t: TFunction, locale: string, who: ReturnType<typeof whoUsed>) {
  if (who.rest <= 0 && who.more === 0) return null;
  const name = who.more > 0 ? t("usageViews.moreAgents", { count: who.more }) : t("usageOverview.otherAgents");
  return who.rest > 0 ? `${name} · ${formatPercent(locale, who.rest)}` : name;
}

/**
 * Who used the window an account's bar shows (`planLine`'s: the tightest one read recently): its agents' parts so
 * far and how full it is, null while it has none to show (unknown, stale, empty, or an older server).
 */
export function barParts(
  usage: UsageOverview["accounts"][number]["usage"],
  now = Date.now(),
): { parts: Part[]; used: number } | null {
  if (!usage) return null;
  const top = planWindows(usage, now)[0];
  if (!top || top.stale || top.used <= 0) return null;
  const parts = usage.windows.find((w) => w.kind === top.kind && w.label === top.label)?.agents;
  return parts && parts.length > 0 ? { parts, used: top.used } : null;
}

type OverviewAccount = UsageOverview["accounts"][number];
type Windows = NonNullable<OverviewAccount["usage"]>;

/** Two logins of one seat as one row: the newest reading, each window with both logins' parts, both logins' agents. */
function sameSeat(a: OverviewAccount & { logins: number }, b: OverviewAccount) {
  const newer = !a.usage || (b.usage !== null && Date.parse(b.usage.at) > Date.parse(a.usage.at));
  const [usage, other] = newer ? [b.usage, a.usage] : [a.usage, b.usage];
  const windows = (u: Windows) =>
    u.windows.map((w) => {
      const theirs = other?.windows.find((o) => o.kind === w.kind && o.label === w.label)?.agents ?? [];
      const more = theirs.filter((x) => !(w.agents ?? []).some((y) => y.agentId === x.agentId));
      return more.length > 0 ? { ...w, agents: [...(w.agents ?? []), ...more] } : w;
    });
  return {
    ...a,
    usage: usage ? { ...usage, windows: windows(usage) } : null,
    agents: [...a.agents, ...b.agents.filter((x) => !a.agents.some((y) => y.agentId === x.agentId))],
    logins: a.logins + 1,
  };
}

/**
 * "Outras contas" as Uso lists them: the logins of one seat as one row (as Contas de IA has them), each named as
 * the app names it, and two of one name side by side, told apart under it (`where`) by their computers ("no
 * MacBook"), or on one computer by whose they are ("de Ana"). `inUse`: an agent thinks with it now; the rest come
 * after, under their own heading.
 */
export function overviewAccounts(t: TFunction, accounts: readonly OverviewAccount[]) {
  const rows: (OverviewAccount & { logins: number })[] = [];
  const bySeat = new Map<string, number>();
  for (const a of accounts) {
    const seat = a.account.seat;
    const at = seat ? bySeat.get(seat) : undefined;
    const first = at === undefined ? undefined : rows[at];
    if (at !== undefined && first) rows[at] = sameSeat(first, a);
    else {
      if (seat) bySeat.set(seat, rows.length);
      rows.push({ ...a, logins: 1 });
    }
  }
  const named = rows.map((r) => ({ ...r, name: accountName(t, r.account) }));
  const names = [...new Set(named.map((r) => r.name))];
  return names
    .flatMap((name) => named.filter((r) => r.name === name))
    .map((r) => {
      const twins = named.filter((o) => o !== r && o.name === r.name);
      const here = twins.some((o) => o.account.machineName === r.account.machineName);
      const where =
        twins.length === 0
          ? null
          : here && r.account.ownerName
            ? t("usageViews.whose", { name: r.account.ownerName })
            : t("aiAccounts.page.on", { computer: r.account.machineName });
      return { ...r, where, inUse: r.agents.length > 0 };
    });
}

/**
 * A plan account's line under its name: its plan, which of two of one name it is, who thinks with it, how many logins
 * it stands for ("Team · no Servidor · usada por Ada").
 */
export function accountSubline(
  t: TFunction,
  row: {
    account: Pick<PlanAccountInfo, "plan">;
    where?: string | null;
    agents: readonly { name: string }[];
    logins: number;
  },
) {
  return [
    row.account.plan ? planName(row.account.plan) : null,
    row.where ?? null,
    accountLine(t, row.agents),
    loginsText(t, { logins: row.logins }),
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The API's month at this pace, after what it spent: "~US$ 6 no fim do mês", or when it passes the budgets ("passa
 * do orçamento sábado", `short`). Null from an older server, which doesn't say.
 */
export function apiPace(
  t: TFunction,
  locale: string,
  api: Pick<NonNullable<UsageOverview["api"]>, "ends" | "full" | "budgetUsd">,
  now = new Date(),
) {
  if (api.ends === undefined) return null;
  if (api.full)
    return { short: true, text: t("usageOverview.apiPaceShort", { day: dayWord(t, locale, api.full, now) }) };
  const value =
    api.budgetUsd !== undefined
      ? usdText(locale, (api.budgetUsd * api.ends) / 100)
      : formatPercent(locale, Math.round(api.ends));
  return { short: false, text: t("usageOverview.apiPace", { value }) };
}

/** How many agents an account's line names before it only counts them. */
const NAMED_USERS = 3;

/**
 * Who thinks with an account now, under its name in "Outras contas": up to three by name ("usada por Ada e Bia"),
 * more by how many ("usada por 8 agentes"), since the faces under its bar already name the ones that used it most.
 */
export function accountLine(t: TFunction, agents: readonly { name: string }[]) {
  const names = agents.map((a) => a.name).filter(Boolean);
  if (names.length === 0) return null;
  return names.length > NAMED_USERS
    ? t("usageOverview.usedByCount", { count: names.length })
    : t("usageOverview.usedBy", { names: joinNames(names, t) });
}

/**
 * The day chart's labels, one per day ("" for none): each day's name over a week, else the first day, every seventh
 * after it and today ("hoje"), a day's number while the month stays the same, its date where it changes.
 */
export function dayAxis(t: TFunction, locale: string, days: readonly { date: string; today: boolean }[]) {
  const at = (date: string) => new Date(`${date}T12:00:00Z`);
  if (days.length <= 8) {
    const weekday = dateFormat(locale, { weekday: "short", timeZone: "UTC" });
    return days.map((d) => (d.today ? t("usageOverview.days.today") : weekday.format(at(d.date)).replace(/\.$/, "")));
  }
  const today = days.findIndex((d) => d.today);
  const number = dateFormat(locale, { day: "numeric", timeZone: "UTC" });
  let month = -1;
  return days.map((d, i) => {
    if (i === today) return t("usageOverview.days.today");
    // A seventh day too close to today's would run into it.
    if (i % 7 !== 0 || (today >= 0 && Math.abs(i - today) < 3)) return "";
    const date = at(d.date);
    const label = date.getUTCMonth() === month ? number.format(date) : formatShortDate(locale, d.date, false, "UTC");
    month = date.getUTCMonth();
    return label;
  });
}

/** A round step for a chart's lines: 2, 5 or 10 times a power of ten, about `lines` of them up to `max`. */
export function niceStep(max: number, lines: number) {
  if (max <= 0) return 1;
  const raw = max / lines;
  const power = 10 ** Math.floor(Math.log10(raw));
  const m = raw / power;
  return (m <= 2 ? 2 : m <= 5 ? 5 : 10) * power;
}

// ── Every account, or one (ADR 0296, addendum of 2026-12-14) ─────────────────

/**
 * A source of the period's tokens by name: the account as every app names it, the API, an account that was removed,
 * or a plan's use from before accounts were recorded.
 */
export function sourceName(t: TFunction, s: Pick<UsageOverviewSource, "type" | "account" | "removed" | "kind">) {
  if (s.type === "api") return t("usageOverview.api");
  if (s.account) return accountName(t, s.account);
  if (s.removed) return t("usageViews.agent.removed");
  return t("usageViews.agent.old", { brand: brandOf({ kind: s.kind ?? "claude_code", provider: null }) });
}

export type OverviewSource = UsageOverviewSource & {
  name: string;
  /** Which of two of one name it is: by its computer ("no MacBook"), or on one computer by whose it is ("de Ana"). */
  where: string | null;
};

/** The sources as Uso lists them, in the server's order (the period's biggest first), each named. */
export function overviewSources(t: TFunction, sources: readonly UsageOverviewSource[]): OverviewSource[] {
  const named = sources.map((s) => ({ ...s, name: sourceName(t, s) }));
  return named.map((s) => {
    const account = s.account;
    const twins = account ? named.filter((o) => o !== s && o.name === s.name && o.account) : [];
    if (!account || twins.length === 0) return { ...s, where: null };
    const here = twins.some((o) => o.account?.machineName === account.machineName);
    return {
      ...s,
      where:
        here && account.ownerName
          ? t("usageViews.whose", { name: account.ownerName })
          : t("aiAccounts.page.on", { computer: account.machineName }),
    };
  });
}

/**
 * A source's line under its name: a plan account's plan, which of two of one name it is, who thinks with it and how
 * many logins it stands for; who thinks through the API; what a removed account or a plan's old use is.
 */
export function sourceSubline(t: TFunction, s: OverviewSource) {
  if (s.account) return accountSubline(t, { account: s.account, where: s.where, agents: s.agents, logins: s.logins });
  if (s.type === "api") return accountLine(t, s.agents);
  return t(s.removed ? "usageViews.agent.removedSub" : "usageViews.agent.oldSub");
}

/** What tells a source apart in the account picker: its plan, and which of two of one name it is ("Team · no MacBook"). */
export function sourcePickLine(s: Pick<OverviewSource, "account" | "where">) {
  return [s.account?.plan ? planName(s.account.plan) : null, s.where].filter(Boolean).join(" · ") || null;
}

/**
 * The chart's series when every account shows: the period's biggest accounts, then the rest as one ("Outras 3
 * contas"), as the models fold theirs. Only the accounts the period used.
 */
export function sourceSeries(t: TFunction, sources: readonly OverviewSource[]): { key: string; name: string }[] {
  const used = sources.filter((s) => s.tokens > 0);
  if (used.length <= OVERVIEW_ROWS) return used.map((s) => ({ key: s.key, name: s.name }));
  const rest = used.slice(OVERVIEW_ROWS - 1);
  return [
    ...used.slice(0, OVERVIEW_ROWS - 1).map((s) => ({ key: s.key, name: s.name })),
    { key: OTHER_MODELS, name: t("usageOverview.otherAccounts", { count: rest.length }) },
  ];
}

/** A source's line under its bar: its share of the period, what it cost ("≈" for a plan's estimate) and its answers. */
export function sourceLine(t: TFunction, locale: string, s: UsageOverviewSource, total: number) {
  return [
    partLine(locale, s, total),
    t("usageOverview.responses", { count: s.responses, n: numberFormat(locale).format(s.responses) }),
  ].join(" · ");
}

/**
 * Where a source stands now, in the words a row has room for, coloured by its level: a plan's tightest windows and
 * its alert ("semana 100% · No limite até 19:59"), the API's month against its budgets and where it ends at this pace,
 * or why an account in use shows no numbers. Null with nothing to say: an account no agent uses that was never read,
 * a removed account, a plan's use from before accounts were recorded, the API with no agent on it.
 */
export function sourceState(
  t: TFunction,
  locale: string,
  s: Pick<UsageOverviewSource, "type" | "account" | "usage" | "budget" | "agents">,
  now = new Date(),
): { text: string; level: PlanLevel } | null {
  if (s.type === "api") {
    const budget = s.budget;
    if (!budget) return null;
    const spent =
      budget.spentUsd !== undefined && budget.budgetUsd !== undefined
        ? t("usageOverview.apiSpent", {
            spent: usdText(locale, budget.spentUsd),
            budget: usdText(locale, budget.budgetUsd),
          })
        : t("usageOverview.apiShare", { percent: formatPercent(locale, budget.percent) });
    const pace = apiPace(t, locale, budget, now);
    return {
      text: [spent, pace?.text].filter(Boolean).join(" · "),
      level: budget.percent >= 100 ? "limited" : pace?.short ? "almost" : "ok",
    };
  }
  if (!s.account) return null;
  const shown = s.usage ? planLine(s.usage, planMeterText(t, locale, now), now.getTime()) : null;
  if (shown) return { text: [shown.line, shown.alert, shown.age].filter(Boolean).join(" · "), level: shown.level };
  const why = notSharedText(t, s.account) ?? (s.agents.length > 0 ? t("usageViews.noWindows") : null);
  return why ? { text: why, level: "ok" } : null;
}

// ── The limit bars of the list by account ──────────────────────────────────────

/** A plan's windows as its bars lay them: the shortest first, a model's own after the plan's. */
const BAR_ORDER = ["five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet", "monthly", "other"];

/** How long a window lasts, to place how much of it is still to come: a month from the same day of the one before. */
function windowSpan(w: { kind: string; label?: string }, resets: number) {
  if (w.kind === "monthly") {
    const end = new Date(resets);
    return (
      resets -
      new Date(end.getFullYear(), end.getMonth() - 1, end.getDate(), end.getHours(), end.getMinutes()).getTime()
    );
  }
  if (w.kind === "five_hour" || modelQuota(w)?.kind === "five_hour") return 5 * HOUR;
  return 7 * DAY;
}

/** "1 d 4 h", "2 h 40 min", "35 min": how long until a window renews, as the tag at the end of its bar says it. */
export function renewsIn(t: TFunction, ms: number) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return t("usageOverview.bar.minutes", { m: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const m = minutes % 60;
    return m > 0 ? t("usageOverview.bar.hoursMinutes", { h: hours, m }) : t("usageOverview.bar.hours", { h: hours });
  }
  const days = Math.floor(hours / 24);
  const h = hours % 24;
  return h > 0 ? t("usageOverview.bar.daysHours", { d: days, h }) : t("usageOverview.bar.days", { d: days });
}

/** What a bar's segment says and draws: how much is left, where the time left stands and when it renews. */
export interface LimitBarSegment {
  key: string;
  name: string;
  amount: string;
  left: number | null;
  pace: number | null;
  renews: string | null;
  label: string;
  level: PlanLevel;
}

function segmentOf(
  t: TFunction,
  locale: string,
  s: { key: string; name: string; used: number; ends: number | null; span: number | null },
  now: number,
): LimitBarSegment {
  const left = Math.max(0, 100 - s.used);
  const amount = t("usageOverview.bar.left", { percent: formatPercent(locale, left < 1 ? left : Math.round(left)) });
  const renews = s.ends !== null ? renewsIn(t, s.ends - now) : null;
  return {
    key: s.key,
    name: s.name,
    amount,
    left,
    pace: s.ends !== null && s.span ? Math.max(0, Math.min(100, ((s.ends - now) / s.span) * 100)) : null,
    renews,
    label: [`${s.name}: ${amount}`, renews ? t("usageOverview.bar.renews", { time: renews }) : null]
      .filter(Boolean)
      .join(", "),
    level: planLevel(s.used),
  };
}

/**
 * A source's bars in the list by account: a plan's windows (its paid extra usage is no limit), the shortest first, or
 * the API's month against its agents' budgets. Each says what is left of it, where the time left until it renews
 * stands, and when that is; a window read too long ago says only when it was read. Empty: nothing known to draw.
 */
export function limitSegments(
  t: TFunction,
  locale: string,
  s: Pick<UsageOverviewSource, "type" | "account" | "usage" | "budget">,
  now = new Date(),
): LimitBarSegment[] {
  const at = now.getTime();
  if (s.type === "api") {
    if (!s.budget) return [];
    // The API's budget months are UTC's (`budgetPeriodOf`).
    const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
    const name = t("usageOverview.bar.budget");
    return [segmentOf(t, locale, { key: "api", name, used: s.budget.percent, ends: end, span: end - start }, at)];
  }
  const usage = s.account ? s.usage : null;
  if (!usage) return [];
  const text = planMeterText(t, locale, now);
  return planWindows(usage, at)
    .filter(limitWindow)
    .sort(
      (a, b) => BAR_ORDER.indexOf(a.kind) - BAR_ORDER.indexOf(b.kind) || (a.label ?? "").localeCompare(b.label ?? ""),
    )
    .map((w): LimitBarSegment => {
      const quota = modelQuota(w);
      const name = quota ? `${quota.group} · ${text.window({ kind: quota.kind })}` : text.window(w);
      const key = `${w.kind}:${w.label ?? ""}`;
      if (w.stale) {
        const amount = text.ago(windowReadAt(usage, w) ?? usage.at);
        return { key, name, amount, left: null, pace: null, renews: null, label: `${name}: ${amount}`, level: "ok" };
      }
      const resets = w.resetsAt ? Date.parse(w.resetsAt) : Number.NaN;
      const ends = resets > at ? resets : null;
      return segmentOf(t, locale, { key, name, used: w.used, ends, span: ends ? windowSpan(w, ends) : null }, at);
    });
}

/**
 * Where a source stands now beside its bars, only what they can't say: a plan's alert ("Quase no limite", "No limite
 * até 19:59") and how old its numbers are; the API's month in money and at this pace; why an account shows none.
 */
export function limitState(
  t: TFunction,
  locale: string,
  s: Pick<UsageOverviewSource, "type" | "account" | "usage" | "budget" | "agents">,
  now = new Date(),
): { text: string; level: PlanLevel } | null {
  const usage = s.type === "plan" && s.account ? s.usage : null;
  const text = planMeterText(t, locale, now);
  const shown = usage ? planLine(usage, text, now.getTime()) : null;
  if (!usage || !shown) return sourceState(t, locale, s, now);
  const { state, until, paid } = planState(usage, now.getTime());
  const alert =
    state === "limited" ? text.limited(until) : paid ? text.paid(paid) : state === "almost" ? text.almost : null;
  const words = [alert, shown.age].filter(Boolean).join(" · ");
  return words ? { text: words, level: shown.level } : null;
}

/**
 * Why one account's view has no answer to give: no agent on the API, an account whose maker doesn't tell or that
 * wasn't read yet, a removed account, a plan's use from before accounts were recorded. Null when it has one to give.
 */
export function sourceNote(
  t: TFunction,
  s: Pick<UsageOverviewSource, "type" | "account" | "usage" | "agents" | "removed">,
): string | null {
  if (s.type === "api") return s.agents.length === 0 ? t("usageOverview.apiNone") : null;
  if (s.account)
    return s.usage
      ? null
      : (notSharedText(t, s.account) ?? t(s.agents.length > 0 ? "usageViews.noWindows" : "usageViews.unused"));
  return t(s.removed ? "usageOverview.removedNote" : "usageOverview.oldNote");
}

/**
 * Whether the account picked is gone (removed since it was picked): the server answered for it and no longer lists it,
 * so every account shows again. Never while the last view stands in for the next one.
 */
export function accountLost(
  account: string | null,
  view: Pick<UsageOverview, "account"> | undefined,
  placeholder: boolean,
  sources: readonly Pick<UsageOverviewSource, "key">[],
) {
  return (
    account !== null &&
    view !== undefined &&
    !placeholder &&
    view.account === account &&
    !sources.some((s) => s.key === account)
  );
}

/**
 * The source the outlook speaks of (a plan's account, one seat's logins as one, or the API), to open its own view;
 * null without one, or from an older server.
 */
export function outlookSource(view: Pick<UsageOverview, "outlook" | "sources">): string | null {
  const o = view.outlook;
  if (!o) return null;
  const sources = view.sources ?? [];
  if (o.kind === "api") return sources.some((s) => s.key === "api") ? "api" : null;
  const a = o.account;
  if (!a) return null;
  const found = sources.find(
    (s) => s.key === a.key || s.account?.key === a.key || (Boolean(a.seat) && s.account?.seat === a.seat),
  );
  return found?.key ?? null;
}
