import type { MachineAccount } from "@agenteschat/client";
import { keys, useAiStatus } from "@agenteschat/client";
import { accountTitle } from "@agenteschat/client/lib/ai-accounts";
import {
  aiStateOf,
  connectsPlanFor,
  gateDims,
  type PlanChoice,
  planLabel,
  planOffSystem,
  planTitle,
} from "@agenteschat/client/lib/no-ai";
import { can } from "@agenteschat/client/lib/permissions";
import { isRightHand, sceneTeam } from "@agenteschat/client/lib/right-hand";
import { Button, DialogFooter, SettingNote } from "@agenteschat/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PlanWithoutAgent, useGatesWithoutAgent } from "@/components/ai/ConnectAiSteps";
import { PlanHold, usePlanHold } from "@/components/ai/plan-hold";
import { ConnectChoices } from "@/components/arrival/ConnectChoices";
import { useDawn } from "@/components/arrival/TeamScene";
import { useConnectAi } from "@/components/connect-ai-context";
import { useOrg } from "@/components/org-context";
import { useDirectory } from "@/hooks/useDirectory";
import { BandDialog } from "./BandDialog";

/**
 * "Add account" (Settings › AI accounts): one more AI account in three screens, in the same narrow dialog under the sky
 * as Connect an AI. Pick the maker, sign in (always a new sign-in, never "sign in again" to one already there), done.
 * Opened once every agent of the person's thinks (else Connect an AI, which gives the account to them): done, the
 * agents move on to it at a limit (the order of use). "Add another" goes straight back to the sign-in, so N accounts
 * of one maker take one sign-in and one paste each.
 */
export function AddAccountDialog({
  start,
  poll,
  onClose,
  onPairComputer,
}: {
  /** The maker already picked (Connect an AI's "Add another"): it opens on its sign-in. */
  start?: PlanChoice;
  poll: number | false;
  onClose: () => void;
  /** Connect a computer, over this dialog; none on the onboarding. */
  onPairComputer?: () => void;
}) {
  const { t } = useTranslation();
  const { org, me } = useOrg();
  const dir = useDirectory(org.id);
  const qc = useQueryClient();
  const connect = useConnectAi();
  const hold = usePlanHold();
  const status = useAiStatus(org.id, true, poll);
  const gates = useGatesWithoutAgent(org.id, true, poll);
  const [choice, setChoice] = useState<PlanChoice | null>(start ?? null);
  // Each "Add another" is a new sign-in from its first step.
  const [round, setRound] = useState(0);
  const [added, setAdded] = useState<MachineAccount | null>(null);
  const [footAt, setFootAt] = useState<HTMLElement | null>(null);
  const day = useDawn(added !== null);
  const mine = dir.agents.filter((a) => connectsPlanFor(a, me.user.id));
  const asleep = (id: string) => (aiStateOf(status.data, id) ?? "no_ai") === "no_ai";
  const done = (account: MachineAccount) => {
    for (const key of [keys.aiAccounts(org.id), keys.planUsage(org.id), keys.brainMachines(org.id)])
      void qc.invalidateQueries({ queryKey: key });
    setAdded(account);
  };

  const another = () => {
    setAdded(null);
    setRound((n) => n + 1);
  };
  const toKey = () => {
    onClose();
    connect?.open({ intent: "api_key" });
  };
  const screen = added ? "done" : choice ? "steps" : "pick";
  const title = added
    ? t("aiAccounts.addFlow.done", { label: accountTitle(t, added) })
    : choice
      ? planTitle(t, choice)
      : t("aiAccounts.addFlow.title");
  const cast = sceneTeam(
    mine,
    mine.find((a) => isRightHand(a)),
  );
  const awake = added !== null || (mine.length > 0 && mine.every((a) => !asleep(a.id)));
  return (
    <BandDialog
      title={title}
      screen={`${screen}:${round}`}
      depth={screen}
      onClose={onClose}
      {...(choice && !added && start === undefined ? { onBack: () => setChoice(null) } : {})}
      scene={{
        agents: cast,
        lead: mine.find((a) => isRightHand(a))?.id,
        awake,
        day,
        more: mine.length - cast.length,
        ...(choice ? { mark: choice, trail: added ? ("done" as const) : ("walk" as const) } : {}),
      }}
      actsRef={screen === "steps" ? setFootAt : undefined}
      footer={
        added && (
          <DialogFooter>
            <Button onClick={another}>
              {t("aiAccounts.addFlow.another", { brand: planLabel(t, choice ?? "claude") })}
            </Button>
            <Button variant="primary" onClick={onClose}>
              {t("connectAi.done")}
            </Button>
          </DialogFooter>
        )
      }
    >
      {hold ? (
        <PlanHold hold={hold} />
      ) : added ? (
        <SettingNote icon="check" live>
          {t("aiHub.order.sub")}
        </SettingNote>
      ) : choice ? (
        <PlanWithoutAgent
          key={`${choice}:${round}`}
          choice={choice}
          gates={gates}
          mayAddKey={can(org, "manage_credentials")}
          onKey={toKey}
          {...(onPairComputer ? { onComputer: onPairComputer } : {})}
          onDone={done}
          plain
          actionsAt={footAt}
        />
      ) : (
        <ConnectChoices
          mayAddKey={can(org, "manage_credentials")}
          dims={(c) => gateDims(gates.at(c).gate)}
          offSystem={(c) => planOffSystem(t, gates.at(c).gate)}
          onPick={(next) => (next === "key" ? toKey() : setChoice(next))}
        />
      )}
    </BandDialog>
  );
}
