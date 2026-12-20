/**
 * The forms a pushed picker is opened from, as each opens its own, for a world that has them (`World.forms`): opened
 * as the app starts (host.tsx), before any screen, so each picker's link shows the list its form gives it. Titles are
 * read when a screen draws them, once the app's words are loaded. Picture builds only.
 */
import { ROLE_DEFAULTS } from "@agenteschat/client/lib/new-agent";
import { parseEnvFile } from "@agenteschat/client/lib/vault";
import i18n from "i18next";
import { openAgentChoose } from "@/features/agents/agent-choose";
import { fullLook } from "@/features/agents/edit";
import { openLookPart } from "@/features/agents/look-part";
import { editNewAgent, startNewAgent } from "@/features/agents/new-agent-flow";
import { startConnectAi } from "@/features/ai/connect-flow";
import { setInviteFlow } from "@/features/auth/invite-flow";
import { setSignInFlow } from "@/features/auth/sign-in-flow";
import { openPeoplePick } from "@/features/calendar/people-pick";
import { codeDraft } from "@/features/coding/draft";
import { openAgentPick } from "@/features/dashboards/agent-pick";
import { openEditRoles } from "@/features/dashboards/edit-roles";
import { setPinDraft } from "@/features/dashboards/logic";
import { openOptionPick } from "@/features/dashboards/option-pick";
import { openTaskPick } from "@/features/issues/pick";
import { EMPTY_INVITE, setInviteDraft } from "@/features/members/draft";
import { openPersonChoose } from "@/features/team/person-choose";
import { openEnvDraft } from "@/features/vault/env-draft";
import { ADA_ID, ADMIN_ROLE_ID, ATLAS_ID } from "../../web/test/fake-api";
import { BOARD_ID, EMPTY_BOARD_ID, INVITE_FLOWS, SIGN_IN_FLOWS } from "./worlds";

const t = (key: string) => i18n.t(key);
const nothing = () => {};

export function openForms() {
  // Who Ada reports to, from her page.
  openAgentChoose({
    get title() {
      return t("team.reportsTo.label");
    },
    ids: [ATLAS_ID],
    picked: [],
    get none() {
      return t("team.reportsTo.none");
    },
    get note() {
      return t("team.reportsTo.help");
    },
    apply: nothing,
  });
  // Ada's eyes, from Edit agent.
  openLookPart({ part: "eyes", look: fullLook(undefined), apply: nothing });
  // A routine's agent, from New routine.
  openAgentPick({
    agentId: ADA_ID,
    get title() {
      return t("routines.form.agent");
    },
    note: "",
    everyone: true,
    ids: [ADA_ID, ATLAS_ID],
    apply: nothing,
  });
  // Where a pinned chart goes, from Pin to a board.
  openOptionPick({
    get title() {
      return t("dashboards.newWidget.destination");
    },
    value: "home",
    options: [
      {
        key: "home",
        icon: "home",
        get label() {
          return t("dashboards.home");
        },
      },
      { key: BOARD_ID, icon: "chart", label: "Acme today" },
      { key: EMPTY_BOARD_ID, icon: "chart", label: "Quarter plan" },
    ],
    apply: nothing,
  });
  // Who else may talk to Ada, from a role's agents.
  openPersonChoose({
    get title() {
      return t("mobile.roles.agents.addPerson");
    },
    people: [{ userId: "u-joao", name: "João", sub: "joao@example.com" }],
    picked: null,
    apply: nothing,
  });
  // Who takes part in an event, from New event.
  openPeoplePick({ value: [{ type: "person", id: "u-joao" }], apply: nothing });
  // Which roles may edit a board shared with the workspace, from Share board.
  openEditRoles({ audience: "workspace", roleIds: [], editRoleIds: [ADMIN_ROLE_ID], apply: nothing });
  // Where a new code session works, from New code session.
  codeDraft.open({
    agentId: ADA_ID,
    repo: "acme/shop",
    repos: ["acme/shop", "acme/app"],
    locals: ["notes"],
    any: true,
  });
  // Who does a task, from New task.
  openTaskPick({ what: "who", value: [{ type: "agent", id: ADA_ID }], apply: nothing });
  // Ada's chart in #eng, pinned to a board.
  setPinDraft({
    messageId: "m-2",
    agentId: ADA_ID,
    blocks: [
      JSON.stringify({
        type: "bar",
        title: "Orders by day",
        labels: ["Mon", "Tue", "Wed", "Thu", "Fri"],
        series: [{ name: "Orders", values: [12, 18, 9, 22, 15] }],
      }),
    ],
  });
  // Connect an AI, past its first page: `connect-1`, the first flow of the app.
  startConnectAi({});
  // The sign-in's pushed steps: Walter's account, with a password and with none, and an address that can't sign up.
  const email = "walter@example.com";
  setSignInFlow(SIGN_IN_FLOWS.account, {
    start: "in",
    email,
    options: { account: true, password: true, providers: ["google", "github"], canSignUp: false },
  });
  setSignInFlow(SIGN_IN_FLOWS.social, {
    start: "in",
    email,
    options: { account: true, password: false, providers: ["github"], canSignUp: false },
  });
  setSignInFlow(SIGN_IN_FLOWS.closed, {
    start: "in",
    email: "bento@example.com",
    options: { account: false, password: false, providers: [], canSignUp: false },
  });
  // Walter's invitation to Bento, past its first screen: Bento new here, his name typed.
  setInviteFlow(INVITE_FLOWS.email, {
    kind: "email",
    preview: { orgName: "Acme", email: "bento@example.com", role: "member", kind: "email", invitedBy: "Walter" },
    name: "Bento",
    nameError: null,
    joinOnSession: false,
    onSigningIn: nothing,
  });
  // Acme's invite link, Bento asking through it: his address typed, its code sent, then proven.
  setInviteFlow(INVITE_FLOWS.link, {
    kind: "link",
    preview: { orgName: "Acme", email: "", role: "member", kind: "link" },
    email: "bento@example.com",
    proof: null,
    sent: { to: "bento@example.com", resendAt: 0 },
    capped: null,
    emailError: null,
    onAsked: nothing,
  });
  setInviteFlow(INVITE_FLOWS.proven, {
    kind: "link",
    preview: { orgName: "Acme", email: "", role: "member", kind: "link" },
    email: "bento@example.com",
    proof: { email: "bento@example.com", code: "246810" },
    sent: { to: "bento@example.com", resendAt: 0 },
    capped: null,
    emailError: null,
    onAsked: nothing,
  });
  // Invite people, as its pickers write to it.
  setInviteDraft("invite", EMPTY_INVITE);
  // Create agent, a developer picked from its list: the card it pushes.
  startNewAgent({ what: "", suggested: "", from: null, channelId: null, accountId: null, levels: {}, mail: {} });
  editNewAgent({
    pick: "dev",
    name: "Davi",
    what: "I fix the bugs you report in #eng and open a pull request for each.",
    look: fullLook(ROLE_DEFAULTS.dev.look),
    instructions: "Fix the bugs people report in #eng, with a test for each. Ask before merging.",
  });
  // Import .env, three keys pasted for the team: the step that reviews them.
  openEnvDraft({
    file: parseEnvFile("SHOP_API_KEY=example-key\nSHOP_REGION=eu-west\nMAIL_FROM=shop@example.com\n"),
    scope: "team",
    leave: nothing,
  });
}
