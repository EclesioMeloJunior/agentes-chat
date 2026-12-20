import { keys, useApi } from "@agenteschat/client";
import { errorText } from "@agenteschat/client/lib/errors";
import { agentGrammar } from "@agenteschat/client/lib/grammar";
import { matchesName } from "@agenteschat/client/lib/text";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { Button, EmptyState, GroupedFooter, GroupedHeader, GroupedList, Text, useToast } from "@/ui";
import { router } from "@/ui/navigation";
import { SettingsPage } from "../settings/parts";
import { useDirectory, useOrgId } from "../shared/hooks";
import { successHaptic } from "../shared/parts";
import { TextArea } from "../shared/TextArea";

/** Opens "Delete" for an agent. */
export const openAgentDelete = (id: string) => router.push({ pathname: "/agent-delete", params: { id } });

/**
 * Deleting an agent for good (ADR 0082), as the web's Configurações › Zona de perigo: what goes and what stays, its
 * name typed to confirm, then the row that deletes it. Admins reach it from "Editar agente", and an archived agent's
 * (it has no profile) from Agentes › Arquivados.
 */
export function DeleteAgentScreen({ id }: { id: string }) {
  const { t } = useTranslation();
  const api = useApi();
  const qc = useQueryClient();
  const toast = useToast();
  const orgId = useOrgId();
  const found = useDirectory().anyAgent(id);
  const agent = found?.former === "deleted" ? undefined : found;
  const [typed, setTyped] = useState("");
  const purge = useMutation({ mutationFn: () => api.agents.purge(orgId, id) });

  if (!agent) {
    return (
      <SettingsPage title={t("agentPage.delete.button")}>
        <EmptyState icon="agent" title={t("mobile.agentEdit.missing")} />
      </SettingsPage>
    );
  }
  const g = agentGrammar(agent.name);
  const ready = matchesName(typed, agent.name) && !purge.isPending;
  const confirm = () => {
    if (!ready) return;
    purge.mutate(undefined, {
      onSuccess: () => {
        successHaptic();
        toast({ title: t("agentPage.delete.done", g), icon: "check" });
        void qc.invalidateQueries({ queryKey: keys.agents(orgId) });
        router.dismissTo("/agents");
      },
    });
  };

  return (
    <SettingsPage title={t("agentPage.delete.title", g)} locked={purge.isPending}>
      {/* What it means, in one line: its messages stay. */}
      <GroupedFooter>{t("agentPage.delete.help")}</GroupedFooter>
      {/* What to type stays in sight over the field (a placeholder went as the first letter came), the name in it. */}
      <GroupedHeader>{t("agentPage.delete.typeName", g)}</GroupedHeader>
      {/* A field row of the page, the list its surface, as every field of the agent's pages. */}
      <GroupedList>
        <TextArea
          value={typed}
          onChangeText={(v) => {
            setTyped(v);
            purge.reset();
          }}
          placeholder={agent.name}
          multiline={false}
          minHeight={50}
          maxLength={64}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={confirm}
          accessibilityLabel={t("agentPage.delete.typeName", g)}
          style={styles.bare}
        />
      </GroupedList>
      {purge.error ? (
        <Text variant="footnote" tone="danger" style={styles.error} accessibilityLiveRegion="polite">
          {errorText(t, purge.error)}
        </Text>
      ) : null}
      {/* A button that deletes, in the danger color, as wide as the page: a row with a faded tile read as dead. */}
      <View style={styles.act}>
        <Button
          variant="secondary"
          danger
          wide
          label={t("agentPage.delete.button")}
          disabled={!ready}
          loading={purge.isPending}
          onPress={confirm}
        />
      </View>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  error: { paddingHorizontal: 16, paddingTop: 8 },
  act: { paddingTop: 24 },
  bare: { borderWidth: 0, borderRadius: 0, backgroundColor: "transparent" },
});
