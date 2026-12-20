import type { InvitationPreview, SignInOptions } from "@agenteschat/client";
import { FIRST_AREAS, type FirstArea } from "@agenteschat/client/lib/first-areas";
import type { OnboardingStepId } from "@agenteschat/client/lib/onboarding";
import { ADA_ID, type FakeState, GENERAL_ID, ORG_ID, seedState, withRightHand } from "../../test/fake-api";

/** What the sign-in asks of the server once an email is typed. */
export const HAS_PASSWORD: SignInOptions = { account: true, password: true, providers: [], canSignUp: false };
export const NEW_EMAIL: SignInOptions = { account: false, password: false, providers: [], canSignUp: true };
export const HAS_SOCIAL: SignInOptions = { account: true, password: false, providers: ["github"], canSignUp: false };
export const SIGN_UP_CLOSED: SignInOptions = { account: false, password: false, providers: [], canSignUp: false };

export const out = (options?: SignInOptions, config: FakeState["authConfig"] = {}) => ({
  me: null,
  ...(options ? { signInOptions: options } : {}),
  authConfig: config,
});

export const INVITED: InvitationPreview = {
  orgName: "Acme",
  email: "rafael@example.com",
  role: "member",
  kind: "email",
  invitedBy: "João",
  agents: [
    { id: ADA_ID, name: "Ada", appearance: { color: "amber", eyes: "dots", accessory: "beanie" } },
    { id: "agent-theo", name: "Theo", appearance: null },
  ],
  account: { exists: false, password: false, providers: [] },
};
export const LINK: InvitationPreview = {
  orgName: "Acme",
  email: "",
  role: "member",
  kind: "link",
  invitedBy: null,
  agents: [],
};

const ROLE: Partial<Record<FirstArea, string>> = {
  support: "Support",
  finance: "Finance",
  marketing: "Marketing",
  tech: "Engineering",
};

/** The agent the work step made for `area`, its first delivery kept and not armed. */
export const madeFor = (state: FakeState, area: FirstArea) => {
  const def = FIRST_AREAS[area];
  state.agents.push({
    id: `agent-${area}`,
    name: def.name,
    handle: def.name.toLowerCase(),
    role: ROLE[area] ?? "",
    instructions: "",
    model: "auto",
    ownerUserId: "u-walter",
    hasCredential: false,
    monthlyBudgetUsd: null,
    createdAt: new Date().toISOString(),
    appearance: def.look,
  });
  state.firstDelivery = {
    agentId: `agent-${area}`,
    area,
    task: "",
    armedAt: null,
    firedAt: null,
    runId: null,
    rest: null,
  };
  return state;
};

/** Signed in with no workspace yet; `cloud`: a new workspace waits for its plan. */
export const newcomer = (cloud = false) => {
  const state = seedState({ agents: [] });
  if (state.me) state.me.organizations = [];
  if (cloud) {
    state.authConfig = { billingUrl: "https://billing.example.com" };
    state.newWorkspaceStanding = { state: "hold", reason: "payment" };
  }
  return state;
};

/** `state` on a server that collects product analytics (`newcomer` by default); `ask`: where the law asks first. */
export const usageNoted = (ask: boolean, state: FakeState = newcomer()) => {
  state.authConfig = {
    analytics: { cookiePrefix: "pa_", cookieDomain: null, asks: ask },
    privacyUrl: "https://example.com/privacy",
  };
  if (state.me) Object.assign(state.me.user, { productAnalytics: !ask, productAnalyticsAsk: ask });
  return state;
};

/** Walter's new Acme (or his personal one) at its onboarding, its right hand alone. */
export const settingUp = (
  opts: { step?: OnboardingStepId; personal?: boolean; area?: FirstArea; cloud?: boolean; name?: string } = {},
) => {
  const state = withRightHand(seedState({ agents: [], connections: [] }));
  if (state.me) {
    state.me.organizations = [
      {
        id: ORG_ID,
        name: opts.name ?? (opts.personal ? "Walter" : "Acme"),
        role: "owner",
        ...(opts.personal ? { mode: "personal" as const } : {}),
        onboarding: { step: opts.step ?? "context", generalChannelId: GENERAL_ID },
        ...(opts.cloud ? { standing: { state: "hold" as const, reason: "payment" } } : {}),
      },
    ];
  }
  if (opts.cloud) state.authConfig = { billingUrl: "https://billing.example.com" };
  if (opts.area) madeFor(state, opts.area);
  return state;
};

/** Walter just joined Acme as a member. */
export const joined = (opts: { makes?: boolean; personal?: boolean; name?: string } = {}) => {
  const state = withRightHand(seedState({ connections: [] }));
  if (state.me) {
    state.me.organizations = [
      {
        id: ORG_ID,
        name: opts.name ?? (opts.personal ? "Personal" : "Acme"),
        role: "member",
        ...(opts.personal ? { mode: "personal" as const } : {}),
        permissions: opts.makes === false ? ["read", "post"] : ["read", "post", "create_agents"],
      },
    ];
  }
  return state;
};

/** No agent has an AI, as a workspace is right after its onboarding. */
export const withoutAi = (state: FakeState) => {
  state.aiStatus = {
    any: false,
    agents: state.agents.map((a) => ({ agentId: a.id, state: "no_ai" as const, reason: "no_key" })),
  };
  return state;
};
