import { keys } from "@agenteschat/client";
import { errorText } from "@agenteschat/client/lib/errors";
import { agentGrammar } from "@agenteschat/client/lib/grammar";
import { matchesName } from "@agenteschat/client/lib/text";
import { Button, Dialog, DialogBody, DialogFooter, Field, Icon, Input, Locked } from "@agenteschat/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useApi } from "@/api/context";
import { useOrg } from "@/components/org-context";
import { useToast } from "@/lib/toast";

/**
 * Deleting an agent for good (ADR 0082), from its page, its right click or, archived, from Equipe: what goes and what
 * stays, then its name typed to confirm. `onDeleted` runs after the toast, before the dialog closes.
 */
export function DeleteAgentDialog({
  agent,
  onClose,
  onDeleted,
}: {
  agent: { id: string; name: string } | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const { t } = useTranslation();
  const { org } = useOrg();
  const api = useApi();
  const qc = useQueryClient();
  const toast = useToast();
  const [typed, setTyped] = useState("");
  const purge = useMutation({ mutationFn: (id: string) => api.agents.purge(org.id, id) });
  const g = agentGrammar(agent?.name ?? "");
  const ready = Boolean(agent) && matchesName(typed, agent?.name ?? "");
  const close = () => {
    setTyped("");
    purge.reset();
    onClose();
  };
  const confirm = () => {
    if (!agent || !ready || purge.isPending) return;
    purge.mutate(agent.id, {
      onSuccess: () => {
        toast.show(t("agentPage.delete.done", g));
        void qc.invalidateQueries({ queryKey: keys.agents(org.id) });
        onDeleted?.();
        close();
      },
    });
  };
  return (
    <Dialog
      open={agent !== null}
      onOpenChange={(open) => !open && close()}
      title={t("agentPage.delete.title", g)}
      closeLabel={t("common.close")}
      size="sm"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          confirm();
        }}
      >
        <Locked when={purge.isPending}>
          <DialogBody>
            <ul className="agp-delete">
              <li className="ac-iconline">
                <Icon name="trash" size={16} />
                <span>{t("agentPage.delete.goes")}</span>
              </li>
              <li className="ac-iconline">
                <Icon name="message" size={16} />
                <span>{t("agentPage.delete.stays")}</span>
              </li>
            </ul>
            <Field
              label={t("agentPage.delete.typeName", g)}
              id="agp-delete-name"
              error={purge.error ? errorText(t, purge.error) : undefined}
            >
              <Input value={typed} autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
            </Field>
          </DialogBody>
        </Locked>
        <DialogFooter>
          <Button type="button" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            variant="danger"
            icon="trash"
            disabled={!ready || purge.isPending}
            loading={purge.isPending}
          >
            {t("agentPage.delete.button")}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

type Deleting = { id: string; name: string };
const DeleteAgentContext = createContext<((agent: Deleting) => void) | null>(null);

/** Opens "Apagar agente" for an agent; null outside the workspace shell. */
export const useDeleteAgentDialog = () => useContext(DeleteAgentContext);

/**
 * One delete dialog for the workspace: an agent's right click opens it wherever the agent shows (the sidebar, a
 * message, its card). Deleted while its conversation or page was open, the workspace opens instead.
 */
export function DeleteAgentProvider({ children }: { children: ReactNode }) {
  const { org } = useOrg();
  const navigate = useNavigate();
  const router = useRouter();
  const [agent, setAgent] = useState<Deleting | null>(null);
  const open = useMemo(() => (a: Deleting) => setAgent({ id: a.id, name: a.name }), []);
  const leave = (id: string) => {
    const path = router.state.location.pathname;
    if (path.includes(`/dm/agent/${id}`) || path.includes(`/agents/${id}`))
      void navigate({ to: "/org/$orgId", params: { orgId: org.id } });
  };
  return (
    <DeleteAgentContext.Provider value={open}>
      {children}
      <DeleteAgentDialog agent={agent} onClose={() => setAgent(null)} onDeleted={() => agent && leave(agent.id)} />
    </DeleteAgentContext.Provider>
  );
}
