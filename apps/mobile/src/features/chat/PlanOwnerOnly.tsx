import { type Agent, useSetAccountPermissions } from "@agenteschat/client";
import { planKeepsOut, planOwnerOnlyText } from "@agenteschat/client/lib/audience";
import { errorText } from "@agenteschat/client/lib/errors";
import { firstName } from "@agenteschat/client/lib/format";
import { agentGrammar } from "@agenteschat/client/lib/grammar";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { Button, Text, useToast } from "@/ui";
import { useOpenDm } from "../new/useOpenDm";
import { useOrgId } from "../shared/hooks";
import { tapHaptic } from "../shared/parts";
import { useRowDirectory, useRowMeId } from "./row-data";

export interface PlanShareAction {
  label: string;
  onPress: () => void;
  primary?: boolean;
}

/**
 * As the web's `usePlanShare`: why an agent whose plan answers only its owner won't answer me (`planKeepsOut`), and the
 * way out. The plan's owner or an admin opens its "Answers everyone" after a confirm in place (the sentence turns into
 * what it does); anyone else asks the plan's owner in their conversation. `resend`: under my message it didn't answer.
 */
export function usePlanShare(agent: Agent | undefined, { resend }: { resend?: boolean } = {}) {
  const { t } = useTranslation();
  const orgId = useOrgId();
  const dir = useRowDirectory();
  const me = useRowMeId();
  const toast = useToast();
  const openDm = useOpenDm();
  const save = useSetAccountPermissions(orgId);
  const [confirming, setConfirming] = useState(false);
  const plan = planKeepsOut(agent);
  if (!agent || !plan) return null;
  const g = agentGrammar(agent.name);
  const ownerName = plan.ownerUserId ? dir.memberById.get(plan.ownerUserId)?.name : undefined;
  const owner = ownerName ? firstName(ownerName) : undefined;
  const text = planOwnerOnlyText(t, agent, (id) => dir.memberById.get(id)?.name);
  const busy = save.isPending;
  const { accountId, ownerUserId } = plan;
  if (plan.canOpen && accountId) {
    const ask: PlanShareAction = {
      label: t("audience.plan.open"),
      primary: true,
      onPress: () => {
        tapHaptic();
        setConfirming(true);
      },
    };
    if (!confirming) return { text, actions: [ask], busy };
    const open = () => {
      tapHaptic();
      save.mutate(
        { accountId, permissions: { reply: { mode: "everyone", userIds: [], roleIds: [] } } },
        {
          onSuccess: () => toast({ title: t(resend ? "audience.plan.openedResend" : "audience.plan.opened", g) }),
          onError: (error) => toast({ title: errorText(t, error), icon: "x" }),
        },
      );
    };
    return {
      text:
        ownerUserId === me
          ? t("audience.plan.confirmMine")
          : owner
            ? t("audience.plan.confirm", { owner })
            : t("audience.plan.confirmThis"),
      actions: [
        { label: t("audience.plan.open"), primary: true, onPress: open },
        { label: t("common.cancel"), onPress: () => setConfirming(false) },
      ],
      busy,
    };
  }
  if (!owner || !ownerUserId || ownerUserId === me) return { text, actions: [], busy };
  return {
    text,
    actions: [
      {
        label: t("audience.plan.ask", { owner }),
        primary: true,
        onPress: () => {
          tapHaptic();
          openDm({ userId: ownerUserId }, { push: true });
        },
      },
    ],
    busy,
  };
}

/** In place of the composer in its conversation, and on its page: why it won't answer me, and the way out. */
export function AgentPlanOwnerOnly({ agent }: { agent: Agent }) {
  const share = usePlanShare(agent);
  if (!share) return null;
  return (
    <View style={styles.locked}>
      <Text variant="small" tone="muted" style={styles.text}>
        {share.text}
      </Text>
      {share.actions.map((a) => (
        <Button
          key={a.label}
          variant={a.primary ? "primary" : "ghost"}
          size="sm"
          wide
          wrap
          label={a.label}
          disabled={share.busy}
          onPress={a.onPress}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  locked: { alignItems: "center", gap: 10, paddingVertical: 6 },
  text: { textAlign: "center" },
});
