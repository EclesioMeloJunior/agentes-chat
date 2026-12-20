import { useAgentBrain, useMachines } from "@agenteschat/client";
import { computerNameOf } from "@agenteschat/client/lib/computer";
import { namesText } from "@agenteschat/client/lib/format";
import { PLAN_CHOICES, type PlanChoice, planLabel, planMark, planOfAccount } from "@agenteschat/client/lib/no-ai";
import { can } from "@agenteschat/client/lib/permissions";
import { isPersonal } from "@agenteschat/client/lib/workspace-mode";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useOrg } from "@/providers/org";
import { GroupedFooter, GroupedList, GroupedRow, ProviderLogo, SkeletonList } from "@/ui";
import { router } from "@/ui/navigation";
import { Gap, SettingsPage } from "../settings/parts";
import { LoadFailed } from "../shared/FirstUse";
import { useDirectory, useMeId } from "../shared/hooks";
import { changesAgentAi } from "../shared/owner";
import { addAccountOffers, agentAddAccountHref, brainStepHref } from "./brain-flow";
import { Note, usePlanHold } from "./parts";

/** The AIs "Add account" lists first, the most used; the others fold under "Another plan", as on the web. */
const ADD_FIRST: readonly PlanChoice[] = ["claude", "chatgpt", "gemini"];
const ADD_MORE = PLAN_CHOICES.filter((c) => !ADD_FIRST.includes(c));

/** "Add account" for an agent, pushed from the end of its AI's account list (`AgentAiScreen`), `from` handed on. */
export const openAgentAddAccount = (agentId: string, from?: string) =>
  router.push(agentAddAccountHref(agentId, from) as never);

/**
 * "Add account" for an agent (ADR 0032, addendum 2026-11-24, the web's "Quem pensa" add screen on the phone): one
 * row per AI, the person's accounts of it on the agent's computer at its end ("You have 1"), the other plans folded
 * under "Another plan" and opened in place, then "API key" for who adds the workspace's keys. The plans are for
 * whoever may change the agent's AI (`changesAgentAi`: a plan serves the whole workspace, ADR 0059 §3). A row opens
 * its step, pushed over this screen: that AI's sign-in (Connect an AI's page for it) or the API key's page, for this
 * agent (`brainStepHref`); once done, its Done goes back to the agent's AI, which says the change with "Undo". On a
 * computer where someone else adds accounts the plans stay listed, dimmed, under the line that says who adds them
 * there. `from`: the message a notice opened these screens from, answered once the agent can think.
 */
export function AgentAddAccountScreen({ agentId, from }: { agentId: string; from?: string }) {
  const { t } = useTranslation();
  const { orgId, org } = useOrg();
  const dir = useDirectory();
  const meId = useMeId();
  const hold = usePlanHold(orgId, org);
  const brain = useAgentBrain(orgId, agentId, true);
  const view = brain.data;
  const [others, setOthers] = useState(false);
  const { plans, keys, lockedHere } = addAccountOffers(
    {
      change: changesAgentAi(dir.memberById, meId, dir.agentById.get(agentId)),
      keys: can(org, "manage_credentials"),
      hold: Boolean(hold),
    },
    view,
  );
  const pairer = useMachines(orgId, lockedHere).data?.find((m) => m.id === view?.computer?.machineId)?.pairedBy;
  const computer = computerNameOf(t, org?.name ?? "", view?.computer?.name ?? "", isPersonal(org));
  // The person's accounts of a plan on the agent's computer.
  const have = (c: PlanChoice) => view?.accounts.filter((a) => a.mine && planOfAccount(a) === c).length ?? 0;
  const add = (c: PlanChoice) => router.push(brainStepHref(agentId, { at: "plan", plan: c }, from) as never);
  const row = (c: PlanChoice) => {
    const n = have(c);
    return (
      <GroupedRow
        key={c}
        leading={<ProviderLogo id={planMark(c)} size="row" />}
        label={planLabel(t, c)}
        {...(n > 0 ? { value: t("agentPage.work.brain.add.have", { count: n }) } : {})}
        chevron
        disabled={lockedHere}
        onPress={() => add(c)}
      />
    );
  };
  return (
    <SettingsPage title={t("agentPage.work.brain.add.pickTitle")}>
      {brain.isPending ? (
        <SkeletonList rows={4} />
      ) : !view ? (
        <LoadFailed onRetry={() => void brain.refetch()} />
      ) : (
        <>
          {lockedHere ? (
            <Note icon="lock" inset>
              {t("connectAi.accountsLocked", { name: pairer?.name.split(" ")[0] ?? "", computer })}
            </Note>
          ) : null}
          <Gap />
          {plans ? (
            <GroupedList>
              {ADD_FIRST.map(row)}
              <GroupedRow
                key="others"
                icon="plus"
                label={t("agentPage.work.brain.add.others")}
                {...(others
                  ? {}
                  : {
                      value: namesText(
                        t,
                        ADD_MORE.map((c) => planLabel(t, c)),
                        2,
                      ),
                    })}
                chevron={!others}
                onPress={() => setOthers((v) => !v)}
              />
              {others ? ADD_MORE.map(row) : null}
            </GroupedList>
          ) : null}
          {keys ? (
            <>
              {plans ? <Gap /> : null}
              <GroupedList>
                <GroupedRow
                  icon="key"
                  label={t("agentPage.work.brain.add.key")}
                  value={t("agentPage.work.brain.add.keyLine")}
                  chevron
                  onPress={() => router.push(brainStepHref(agentId, { at: "key" }, from) as never)}
                />
              </GroupedList>
            </>
          ) : null}
          {plans ? <GroupedFooter>{t("agentPage.work.brain.add.pickFoot")}</GroupedFooter> : null}
        </>
      )}
    </SettingsPage>
  );
}
