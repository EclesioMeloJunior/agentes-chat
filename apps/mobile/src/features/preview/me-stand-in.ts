import {
  type Agent,
  type ApiClient,
  type AuthConfig,
  keys,
  type Me,
  type Member,
  type OrgSummary,
} from "@agenteschat/client";
import { QueryClient } from "@tanstack/react-query";
import { PREVIEW_ORG_ID } from "@/providers/org";

/**
 * Measuring builds only (`app/preview/kit/me`): You as a person sees it in their personal workspace, with two more
 * workspaces and six agents of their own, drawn by the app's own screen. Stand-in names only.
 */

const ME = "preview-me";
const JOINED = "2026-01-05T12:00:00.000Z";

/** Where the person is (their personal workspace, the current one) and the two more they belong to. */
export const ME_ORGS: OrgSummary[] = [
  {
    id: PREVIEW_ORG_ID,
    name: "Pessoal",
    role: "owner",
    mode: "personal",
    permissions: ["read"],
    start: { page: "home", channelId: null },
    showActivity: false,
    agentStyle: null,
    chatPrefs: {},
  },
  { id: "preview-shop", name: "Loja Exemplo", role: "member", mode: "team", permissions: ["read"] },
  { id: "preview-studio", name: "Estúdio Exemplo", role: "owner", mode: "team", permissions: ["read"] },
];

const ME_ROW: Me = {
  user: { id: ME, name: "Ana", email: "ana@example.com", image: null },
  organizations: ME_ORGS,
};

const MEMBER: Member = {
  userId: ME,
  name: "Ana",
  email: "ana@example.com",
  image: null,
  role: "owner",
  joinedAt: JOINED,
  handle: "ana",
  timezone: "America/Sao_Paulo",
};

/** Six agents of the person's own: You lists three and "See all"; four stand on the sky's horizon. */
const AGENT_ROWS = [
  ["Atlas", "Analista de vendas", "violet"],
  ["Theo", "Suporte ao cliente", "teal"],
  ["Ada", "Pesquisa", "amber"],
  ["Iris", "Agenda e lembretes", "rose"],
  ["Leo", "Finanças da casa", "green"],
  ["Nina", "Conteúdo", "sky"],
] as const;

const AGENTS: Agent[] = AGENT_ROWS.map(([name, role, color], i) => ({
  id: `preview-agent-${i + 1}`,
  name,
  handle: name.toLowerCase(),
  role,
  instructions: "",
  model: "m",
  ownerUserId: ME,
  hasCredential: true,
  createdAt: JOINED,
  owns: true,
  canManage: true,
  canEdit: true,
  appearance: { color, eyes: "round" },
}));

/** Their ids, for a screen that draws their faces (the team past Chats' end, `PreviewRows`), in the same order. */
export const STAND_IN_AGENT_IDS = AGENTS.map((agent) => agent.id);

/** A cache of the screen's own, holding the person, their workspace's people and agents, never read again. */
export function meStandInCache(): QueryClient {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY, refetchOnWindowFocus: false } },
  });
  cache.setQueryData(keys.me, ME_ROW);
  cache.setQueryData(keys.members(PREVIEW_ORG_ID), [MEMBER]);
  cache.setQueryData(keys.agents(PREVIEW_ORG_ID), AGENTS);
  cache.setQueryData(keys.formerAgents(PREVIEW_ORG_ID), []);
  return cache;
}

/** `meStandInCache` on a server that collects product analytics where the law asks first, the person not asked yet. */
export function usageAskedCache(): QueryClient {
  const cache = meStandInCache();
  cache.setQueryData<Me>(keys.me, {
    ...ME_ROW,
    user: { ...ME_ROW.user, productAnalytics: false, productAnalyticsAsk: true },
  });
  cache.setQueryData<AuthConfig>(keys.authConfig, {
    socialProviders: { google: false, github: false },
    signupOpen: true,
    firstRun: false,
    privacyUrl: "https://example.com/privacy",
    analytics: { cookiePrefix: "pa_", cookieDomain: null, asks: true },
  });
  return cache;
}

/** An API whose every call waits for good: what the cache doesn't hold stays as it is while loading. */
export function silentApi(): ApiClient {
  const waits = () => new Promise<never>(() => {});
  const call: unknown = new Proxy(waits, {
    // Not a promise itself (`then`), nor a value to print: any other name is another call.
    get: (_target, key) => (typeof key === "symbol" || key === "then" ? undefined : call),
    apply: waits,
  });
  return call as ApiClient;
}
