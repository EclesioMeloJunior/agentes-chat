import { type OrgSummary, useAuthConfig } from "@agenteschat/client";
import { Button, Card, Disclosure, Section } from "@agenteschat/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DeleteWorkspaceDialog, DeletionLine, ResetWorkspaceDialog } from "@/components/DeleteWorkspace";
import { useOpenParam } from "@/lib/open-param";
import "./deletion.css";

/**
 * Owners, at the bottom of Workspace › General: resetting and deleting the workspace, in one fold closed by default.
 * Each says what goes (and stays) before its button. The delete dialog is kept in the address (`?delete=1`), which the
 * phone, the account's blockers and a sign-in again open. A module of its own: `DeleteWorkspace` loads with the app
 * (the account menu's dialogs), this one only with Settings.
 */
export function WorkspaceDangerCard({ org }: { org: Pick<OrgSummary, "id" | "name"> }) {
  const { t } = useTranslation();
  const config = useAuthConfig().data;
  const [deleting, setDeleting] = useOpenParam("delete");
  const [resettingOpen, setResettingOpen] = useState(false);
  // Started here: the fold says so until the workspace starts over (`org.reset` reads every list again).
  const [resetting, setResetting] = useState(false);
  return (
    <Card className="settings-danger">
      <Disclosure summary={t("resetOrg.cardTitle")} defaultOpen={deleting !== null}>
        <Section title={t("resetOrg.row.title")}>
          <ul className="deletion-lines">
            <DeletionLine icon="trash">{t("resetOrg.goes")}</DeletionLine>
            <DeletionLine icon="check">{t("resetOrg.stays")}</DeletionLine>
            {config?.billingUrl && <DeletionLine icon="coin">{t("resetOrg.plan")}</DeletionLine>}
          </ul>
          <span>
            <Button size="sm" variant="danger" disabled={resetting} onClick={() => setResettingOpen(true)}>
              {resetting ? t("resetOrg.resetting", { name: org.name }) : t("resetOrg.submit")}
            </Button>
          </span>
        </Section>
        <Section title={t("deleteOrg.card.title")}>
          <p className="deletion-note">{t("deleteOrg.card.text", { name: org.name })}</p>
          <span>
            <Button size="sm" variant="danger" onClick={() => setDeleting(1)}>
              {t("deleteOrg.card.button")}
            </Button>
          </span>
        </Section>
      </Disclosure>
      <DeleteWorkspaceDialog org={org} open={deleting !== null} onClose={() => setDeleting(null)} />
      <ResetWorkspaceDialog
        org={org}
        open={resettingOpen}
        onClose={() => setResettingOpen(false)}
        onStarted={() => {
          setResettingOpen(false);
          setResetting(true);
        }}
      />
    </Card>
  );
}
