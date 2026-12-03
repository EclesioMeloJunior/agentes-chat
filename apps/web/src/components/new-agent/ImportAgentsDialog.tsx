import type { MigrationBundle } from "@agenteschat/client";
import type { ImportCard } from "@agenteschat/client/lib/import/flow";
import { Dialog, DialogBody, Spinner } from "@agenteschat/ui";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ImportFlow, type OneAgentImport, useImportFlow } from "@/components/ImportFlow";

/**
 * "Trazer agentes de outro app" over whatever asked for it (the new agent's card, the onboarding's work step, the first
 * agent's checklist): the import runs here, so what was being filled in behind it stays. It stays open while files are
 * read or sent. `card`: the app already picked (the onboarding's list of apps), whose own steps it opens on. `one`: the
 * onboarding's, where one agent comes. `later`: an export an onboarding import left for later, opened read already.
 */
export function ImportAgentsDialog({
  orgId,
  standalone = false,
  card = null,
  one,
  later,
  onClose,
}: {
  orgId: string;
  /** In a workspace already open: the report links to what arrived. */
  standalone?: boolean;
  card?: ImportCard | null;
  one?: OneAgentImport;
  later?: MigrationBundle;
  /** `applied`: something came before it closed. */
  onClose: (result: { applied: boolean }) => void;
}) {
  const { t } = useTranslation();
  const flow = useImportFlow(orgId, card);
  const running = Boolean(flow.busy) || Boolean(flow.copy?.running);
  // The export left for later is planned once, as the dialog opens.
  const loaded = useRef(false);
  const { load } = flow;
  useEffect(() => {
    if (!later || loaded.current) return;
    loaded.current = true;
    void load(later);
  }, [later, load]);
  const loading = Boolean(later) && !flow.planned && !flow.failure;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !running && onClose({ applied: flow.report !== null })}
      title={t("shell.importAgents")}
      closeLabel={t("common.close")}
      width={720}
    >
      <DialogBody>
        {loading ? (
          <p className="imp-sheet__wait" role="status">
            <Spinner />
          </p>
        ) : (
          <ImportFlow flow={flow} orgId={orgId} standalone={standalone} level={3} one={one} />
        )}
      </DialogBody>
    </Dialog>
  );
}
