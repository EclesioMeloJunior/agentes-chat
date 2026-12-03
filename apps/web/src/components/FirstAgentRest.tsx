import { type Agent, keys, type MigrationBundle, useFirstDeliveryRow } from "@agenteschat/client";
import { joinNames } from "@agenteschat/client/lib/format";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { lazy, type ReactNode, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { useApi } from "@/api/context";
import type { SetupCardRow } from "@/components/AgentSetup";
import { useOrg } from "@/components/org-context";

/** The import, loaded only when asked for. */
const ImportAgentsDialog = lazy(() =>
  import("@/components/new-agent/ImportAgentsDialog").then((m) => ({ default: m.ImportAgentsDialog })),
);

/** Up to this many are named in the row's title; more are counted. */
const NAMED = 3;

/**
 * The other agents the person's onboarding import left for later (ADR 0264 addendum of 2026-11-29), as a row of their
 * first agent's checklist: Trazer opens the import on them, the export read already and all of them picked, and once
 * something came they are let go; Agora não lets them go now. Null (no row) for any other agent, or with none left.
 */
export function useFirstAgentRestRow(agent: Agent): { row: SetupCardRow | null; dialog: ReactNode } {
  const { t } = useTranslation();
  const { org } = useOrg();
  const api = useApi();
  const qc = useQueryClient();
  const delivery = useFirstDeliveryRow(org.id).data;
  const rest = delivery?.agentId === agent.id ? delivery.rest : null;
  const [later, setLater] = useState<MigrationBundle | null>(null);
  const settled = () => qc.invalidateQueries({ queryKey: keys.firstDelivery(org.id) });
  const drop = useMutation({ mutationFn: () => api.firstAgents.dropRest(org.id), onSettled: settled });
  // Read when asked for: the export is only in this answer, never in the first delivery's.
  const open = useMutation({
    mutationFn: () => api.firstAgents.rest(org.id),
    onSuccess: (kept) => {
      if (kept) setLater(kept.bundle);
      else void settled();
    },
  });

  const dialog = later && (
    <Suspense fallback={null}>
      <ImportAgentsDialog
        orgId={org.id}
        standalone
        later={later}
        onClose={({ applied }) => {
          setLater(null);
          if (applied) drop.mutate();
        }}
      />
    </Suspense>
  );
  if (!rest || rest.names.length === 0) return { row: null, dialog };
  const count = rest.names.length;
  return {
    row: {
      key: "rest",
      icon: "plus",
      done: false,
      title:
        count > NAMED
          ? t("agentSetup.rest.titleMany", { count })
          : t("agentSetup.rest.title", { names: joinNames(rest.names, t) }),
      desc: t("agentSetup.rest.desc", { count, app: rest.app }),
      action: { label: t("agentSetup.rest.action"), onClick: () => open.mutate() },
      skip: { label: t("agentSetup.rest.later"), onClick: () => drop.mutate(), busy: drop.isPending },
    },
    dialog,
  };
}
