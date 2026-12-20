import { useAiStatus } from "@agenteschat/client";
import { agentGrammar } from "@agenteschat/client/lib/grammar";
import { agentPlan, mayConnectAi } from "@agenteschat/client/lib/no-ai";
import * as WebBrowser from "expo-web-browser";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { useOrg } from "@/providers/org";
import { GroupedList, GroupedRow } from "@/ui";
import { useDirectory, useMeId } from "../shared/hooks";
import { BRAIN_LIST, opensAgentBrain } from "./brain-flow";
import { openAgentBrain, openConnectAi } from "./NoAiCard";

/**
 * As the web's `SignedOutLines`: the agents of `agentIds` whose own account is signed out or held by its provider, on an
 * agent's page and on its computer's. It can't think, or another account thinks for it meanwhile; whose account it is signs it in again
 * from the row, everyone else reads it. For who may change the agent's AI, a row opens its own brain screens:
 * "Thinks with" to switch from an account on hold, or signing its account in again right over it (as its "Sign in again");
 * anyone else, Connect an AI.
 */
export function SignedOutRows({ agentIds }: { agentIds: readonly string[] }) {
  const { t } = useTranslation();
  const { orgId, org } = useOrg();
  const status = useAiStatus(orgId);
  const dir = useDirectory();
  const meId = useMeId();
  const rows = (status.data?.agents ?? []).filter((a) => a.signedOut && agentIds.includes(a.agentId));
  if (rows.length === 0) return null;
  return (
    <GroupedList>
      {rows.map(({ agentId, signedOut }) => {
        if (!signedOut) return null;
        const agent = dir.agentById.get(agentId);
        const words = { ...agentGrammar(agent?.name ?? t("channel.unknownAgent")), account: signedOut.label };
        const mine = signedOut.ownerUserId === meId;
        const { hold } = signedOut;
        if (hold)
          return (
            <Fragment key={agentId}>
              <GroupedRow
                icon="pause"
                label={
                  signedOut.via ? t("noAi.heldVia", { ...words, via: signedOut.via }) : t("noAi.heldAccount", words)
                }
                labelLines={3}
                {...(mayConnectAi(agent, meId, org)
                  ? {
                      sub: t("noAi.heldSwitch"),
                      chevron: true,
                      onPress: () =>
                        opensAgentBrain(agent, meId, dir.memberById)
                          ? openAgentBrain(agentId, BRAIN_LIST)
                          : openConnectAi({ agentId, plan: agentPlan(agent) ?? undefined }),
                    }
                  : {})}
              />
              {mine && hold.appealUrl ? (
                <GroupedRow
                  label={t("aiAccounts.held.appeal")}
                  accent
                  chevron
                  onPress={() => void WebBrowser.openBrowserAsync(hold.appealUrl as string)}
                />
              ) : null}
            </Fragment>
          );
        return (
          <GroupedRow
            key={agentId}
            icon="bolt"
            label={
              signedOut.via
                ? t("noAi.signedOutVia", { ...words, via: signedOut.via })
                : t("noAi.signedOutAccount", words)
            }
            labelLines={3}
            {...(mine
              ? {
                  sub: t("agentPage.work.brain.signInAgain"),
                  chevron: true,
                  onPress: () => {
                    const plan = agentPlan(agent);
                    if (plan && opensAgentBrain(agent, meId, dir.memberById))
                      openAgentBrain(agentId, { at: "again", plan });
                    else openConnectAi({ agentId, plan: plan ?? undefined });
                  },
                }
              : {})}
          />
        );
      })}
    </GroupedList>
  );
}
