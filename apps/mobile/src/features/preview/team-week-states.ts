import type {
  Agent,
  Channel,
  Me,
  Member,
  Message,
  Model,
  OrgSummary,
  Proposal,
  WaitingList,
} from "@agenteschat/client";
import { RIGHT_HAND_DEFAULT } from "@agenteschat/client/lib/right-hand";
import type { LodiPrefs } from "@agenteschat/client/lib/right-hand-prefs";
import type { TeamWeekCard } from "@agenteschat/client/lib/team-week";

/**
 * Measuring builds only (`app/preview/kit/team-week`): the right hand's weekly card in its DM with the person, with
 * three of its own fixes under its agents' faces, each as its review ended (ADR 0219): two left out, one applied. Stand-in
 * names and words only.
 */

export const PREVIEW_DM = "preview-dm";
export const PREVIEW_ME = "preview-me";
export const PREVIEW_LODI = "preview-lodi";
const ADA = "preview-ada";
const THEO = "preview-theo";
const NINA = "preview-nina";
const GENERAL = "preview-general";
const NANO = 1_000_000_000;

/** Today at this hour on the phone's clock, so the card reads the time a conversation shows. */
function today(hour: number, minute: number): string {
  const at = new Date();
  at.setHours(hour, minute, 0, 0);
  return at.toISOString();
}

/** The workspace, as its owner reads it: an administrator's card (the week's money, the weekly schedule). */
export const PREVIEW_ORG: OrgSummary = {
  id: "preview",
  name: "Loja Exemplo",
  role: "owner",
  permissions: ["administrator"],
};

const agentRow = (id: string, name: string, role: string, color: string): Agent => ({
  id,
  name,
  handle: name.toLowerCase(),
  role,
  instructions: "",
  model: "preview-model-large",
  ownerUserId: PREVIEW_ME,
  hasCredential: true,
  createdAt: today(8, 0),
  owns: true,
  canManage: true,
  canEdit: true,
  appearance: { color, eyes: "round" },
});

/** The right hand (ADR 0137), whose DM the card is in, and the three agents its fixes are about. */
export const PREVIEW_AGENTS: Agent[] = [
  {
    ...agentRow(PREVIEW_LODI, "Lodi", "Braço direito", "sky"),
    appearance: { ...RIGHT_HAND_DEFAULT.appearance },
    builtin: "right_hand",
  },
  agentRow(ADA, "Ada", "Analista de vendas", "violet"),
  agentRow(THEO, "Theo", "Suporte", "teal"),
  agentRow(NINA, "Nina", "Atendimento", "rose"),
];

export const PREVIEW_MEMBER: Member = {
  userId: PREVIEW_ME,
  name: "Ana",
  email: "ana@example.com",
  image: null,
  role: "owner",
  joinedAt: today(8, 0),
  handle: "ana",
  timezone: "America/Sao_Paulo",
};

export const PREVIEW_ME_ROW: Me = {
  user: { id: PREVIEW_ME, name: "Ana", email: "ana@example.com", image: null },
  organizations: [],
};

export const PREVIEW_CHANNELS: Channel[] = [
  { id: GENERAL, name: "general", topic: "", visibility: "public", isMember: true, createdAt: today(8, 0) },
];

/** The two models the applied fix moves between, by their names. */
export const PREVIEW_MODELS: { models: Model[]; defaultModel: string } = {
  models: [
    {
      id: "preview-model-large",
      label: "Claude Sonnet 5.5",
      provider: "anthropic",
      inputUsdPerMTok: 3,
      outputUsdPerMTok: 15,
    },
    {
      id: "preview-model-small",
      label: "Claude Haiku 5.5",
      provider: "anthropic",
      inputUsdPerMTok: 1,
      outputUsdPerMTok: 5,
    },
  ],
  defaultModel: "preview-model-large",
};

/** The weekly card every Friday at 5 PM, the daily one at 6 PM. */
export const PREVIEW_PREFS: LodiPrefs = {
  weekOff: false,
  day: 5,
  weekHour: 17,
  dayOff: false,
  dayHour: 18,
  digestOff: false,
  remindOff: false,
  learnOff: false,
  timezone: "America/Sao_Paulo",
  dayTimezone: "America/Sao_Paulo",
  switches: [],
};

export const PREVIEW_WAITING: WaitingList = { items: [], count: 0 };

const LODI_BY = { agentId: PREVIEW_LODI, name: "Lodi" };

/**
 * One of the right hand's fixes as its review ended (`reviewed`, by the right hand), with the review's line. `locale`:
 * the language the review wrote it in for people (`reviewLocale`); none on a row from before it did, written in
 * English for the agent.
 */
function fix(
  id: string,
  agentId: string,
  settings: NonNullable<Proposal["settings"]>,
  ended: { status: "accepted" | "refused"; review: string; locale?: string },
): Proposal {
  const accepted = ended.status === "accepted";
  return {
    id,
    agentId,
    proposedByAgentId: PREVIEW_LODI,
    target: { type: "agent_settings", agentId },
    settings,
    requestedBy: { userId: PREVIEW_ME, name: "Ana" },
    title: "",
    why: "",
    evidence: [],
    before: "",
    after: "",
    status: ended.status,
    stale: false,
    canDecide: true,
    decider: { type: "admins" },
    createdAt: today(9, 0),
    decidedBy: null,
    decidedByAgent: LODI_BY,
    review: ended.review,
    // Spread, not written as a field: the same data feeds builds whose `Proposal` has no `reviewLocale` yet.
    ...(ended.locale ? { reviewLocale: ended.locale } : {}),
    reviewed: true,
    undoable: accepted,
    applicable: !accepted,
    undoneBy: null,
    undoneAt: null,
    decidedAt: today(9, 1),
  } as Proposal;
}

/**
 * The fixes, top to bottom: Theo into #general, left out with a line from before the review wrote for people (English,
 * naming the setting by its id); Ada's budget, left out with a long line in Portuguese; Nina's smaller model, applied.
 */
export const PREVIEW_PROPOSALS: Proposal[] = [
  fix("preview-p-channel", THEO, [{ field: "channel_add", channelId: GENERAL, from: null, to: true }], {
    status: "refused",
    review:
      "Leaving out channel_add for Theo: a settings change nobody asked for, only the agent's own note that it sits in no channel.",
  }),
  fix("preview-p-budget", ADA, [{ field: "budget", from: 20 * NANO, to: 30 * NANO }], {
    status: "refused",
    review:
      "A Ada parou no limite do orçamento só uma vez nesta semana e ninguém pediu mais dinheiro para ela, então o aumento fica para quem cuida dela decidir quando precisar.",
    locale: "pt-BR",
  }),
  fix("preview-p-model", NINA, [{ field: "model", from: "preview-model-large", to: "preview-model-small" }], {
    status: "accepted",
    review: "As respostas da Nina nesta semana foram curtas, e um modelo menor dá conta por um terço do custo.",
    locale: "pt-BR",
  }),
];

/** The week's card, as the server posts it in the right hand's DM (`meta.actionCard`). */
export const PREVIEW_CARD: TeamWeekCard = {
  kind: "team_week",
  forUserId: PREVIEW_ME,
  period: "week",
  from: "2026-11-23",
  to: "2026-11-29",
  timezone: "America/Sao_Paulo",
  stats: { done: 23, stuck: 1, waiting: 0, spentNanoUsd: 41 * NANO, budgetNanoUsd: 120 * NANO },
  worked: [{ kind: "runs", agentId: ADA, channelId: GENERAL, count: 14 }],
  rows: [
    { id: `channel:${THEO}`, kind: "channel", agentId: THEO, proposalId: "preview-p-channel", channelId: GENERAL },
    {
      id: `budget:${ADA}`,
      kind: "budget",
      agentId: ADA,
      proposalId: "preview-p-budget",
      stops: 1,
      from: 20 * NANO,
      to: 30 * NANO,
    },
    {
      id: `model:${NINA}`,
      kind: "model",
      agentId: NINA,
      proposalId: "preview-p-model",
      from: "preview-model-large",
      to: "preview-model-small",
    },
  ],
  proposalIds: PREVIEW_PROPOSALS.map((p) => p.id),
  done: {},
  dismissedAt: null,
};

/** The right hand's message carrying the card: its words are the week's line, in the reader's language. */
export const PREVIEW_MESSAGE: Message = {
  id: "preview-week",
  channelId: PREVIEW_DM,
  threadId: null,
  author: { type: "agent", id: PREVIEW_LODI },
  body: "",
  mentionedAgentIds: [],
  agentRunId: null,
  meta: {
    bodyCode: "team_week",
    bodyParams: { from: PREVIEW_CARD.from, to: PREVIEW_CARD.to },
    actionCard: PREVIEW_CARD,
  },
  createdAt: today(9, 0),
};
