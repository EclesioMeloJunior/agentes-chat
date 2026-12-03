import { useWhatsApp, useWhatsAppActions, type WhatsAppAccount } from "@agenteschat/client";
import { errorText } from "@agenteschat/client/lib/errors";
import { can } from "@agenteschat/client/lib/permissions";
import {
  Button,
  Chip,
  type ChipTone,
  Dialog,
  DialogBody,
  DialogFooter,
  Field,
  type IconName,
  InfoHint,
  Input,
  List,
} from "@agenteschat/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useOrg } from "@/components/org-context";

/*
 * The workspace's WhatsApp accounts for agents (ADR 0274 and its addendum on several accounts), in Settings ›
 * Connectors for who manages connectors, only where the server has the WhatsApp service: each linked phone under the
 * name people gave it, the QR to link one, read again every 2 s while it waits (`useWhatsApp`), and adding, renaming
 * and unlinking one without touching the others.
 */

const STATE_CHIP: Record<WhatsAppAccount["state"], { icon?: IconName; tone?: ChipTone }> = {
  off: {},
  starting: { icon: "waiting", tone: "waiting" },
  qr: { icon: "waiting", tone: "waiting" },
  open: { icon: "check", tone: "done" },
  closed: { icon: "alert", tone: "waiting" },
};

/** The longest name an account takes, the server's own limit. */
const LABEL_MAX = 40;
/** What the first account is called unless the person types another name. */
const FIRST_LABEL = "WhatsApp";

/** The digits with a plus, the way WhatsApp shows a number it has no name for. */
const shown = (phone: string | null) => (phone ? `+${phone}` : "");

/** The one dialog that asks an account's name: to add it (then its QR follows) or to rename it. */
function NameDialog({
  title,
  action,
  initial,
  pending,
  error,
  onSave,
  onClose,
}: {
  title: string;
  action: string;
  initial: string;
  pending: boolean;
  error: string | null;
  onSave: (label: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [label, setLabel] = useState(initial);
  const ok = label.trim() !== "";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={title} closeLabel={t("common.close")} width={440}>
      <form
        style={{ display: "contents" }}
        onSubmit={(e) => {
          e.preventDefault();
          if (ok && !pending) onSave(label.trim());
        }}
      >
        <DialogBody>
          <Field
            label={t("whatsApp.name")}
            hint={{ name: t("common.about", { label: t("whatsApp.name") }), text: t("whatsApp.nameHint") }}
            error={error ?? undefined}
          >
            <Input value={label} maxLength={LABEL_MAX} onChange={(e) => setLabel(e.target.value)} autoFocus />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={!ok || pending} loading={pending}>
            {action}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

export function WhatsAppPanel() {
  const { t } = useTranslation();
  const { org } = useOrg();
  const admin = can(org, "manage_connectors");
  const status = useWhatsApp(org.id, admin);
  const { add, connect, rename, remove } = useWhatsAppActions(org.id);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<WhatsAppAccount | null>(null);
  const [unlinking, setUnlinking] = useState<WhatsAppAccount | null>(null);
  const view = status.data;
  // No service on this server (or not who links it): nothing about WhatsApp shows.
  if (!admin || (!view && !status.isError) || (view && !view.available)) return null;

  const accounts = view?.accounts ?? [];
  const openAdd = () => {
    add.reset();
    setAdding(true);
  };

  return (
    <section className="gh-app wa-panel" aria-labelledby="sec-whatsapp">
      <div className="gh-app__head">
        <div className="ac-hintline">
          <h3 id="sec-whatsapp" className="ac-card__title">
            {t("whatsApp.title")}
          </h3>
          <InfoHint name={t("common.about", { label: t("whatsApp.title") })}>{t("whatsApp.text")}</InfoHint>
        </div>
        {view && accounts.length > 0 && accounts.length < view.max && (
          <Button size="sm" onClick={openAdd}>
            {t("whatsApp.add")}
          </Button>
        )}
      </div>
      <List aria-label={t("whatsApp.title")}>
        {!view ? (
          <div className="ac-list__row">
            <span className="small muted">{t("whatsApp.failed")}</span>
            <span className="ac-acts">
              <Button size="sm" loading={status.isFetching} onClick={() => void status.refetch()}>
                {t("whatsApp.retry")}
              </Button>
            </span>
          </div>
        ) : accounts.length === 0 ? (
          <div className="ac-list__row">
            <span className="small muted">{t("whatsApp.off")}</span>
            <span className="ac-acts">
              <Button size="sm" variant="primary" onClick={openAdd}>
                {t("whatsApp.connect")}
              </Button>
            </span>
          </div>
        ) : (
          accounts.map((account) => {
            const chip = STATE_CHIP[account.state];
            const busy = connect.isPending && connect.variables === account.id;
            if (account.state === "qr" && account.qr)
              return (
                <div key={account.id} className="ac-list__row wa-panel__scan">
                  <img className="wa-panel__qr" src={account.qr} alt={t("whatsApp.qrAlt")} width={200} height={200} />
                  <span className="list-col">
                    <span className="list-title">{account.label}</span>
                    <span>{t("whatsApp.scanTitle")}</span>
                    <span className="small muted">{t("whatsApp.scanSteps")}</span>
                    <span className="ac-acts">
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={remove.isPending && remove.variables === account.id}
                        onClick={() => remove.mutate(account.id)}
                      >
                        {t("common.cancel")}
                      </Button>
                    </span>
                  </span>
                </div>
              );
            const waiting = account.state === "starting" || account.state === "qr";
            const failed = connect.isError && connect.variables === account.id;
            return (
              <div key={account.id} className="ac-list__row">
                <span className="list-col">
                  <span className="list-title">{account.label}</span>
                  <span className="small muted">
                    {failed
                      ? errorText(t, connect.error)
                      : account.state === "open"
                        ? shown(account.phone) || t("whatsApp.linked")
                        : t(
                            waiting
                              ? "whatsApp.starting"
                              : account.state === "closed"
                                ? "whatsApp.closed"
                                : "whatsApp.off",
                          )}
                  </span>
                </span>
                <span className="ac-acts">
                  <Chip icon={chip.icon} tone={chip.tone}>
                    {t(`whatsApp.state.${account.state}`)}
                  </Chip>
                  {account.state === "off" && (
                    <Button size="sm" loading={busy} disabled={busy} onClick={() => connect.mutate(account.id)}>
                      {t("whatsApp.connect")}
                    </Button>
                  )}
                  <Button
                    variant="link"
                    onClick={() => {
                      rename.reset();
                      setRenaming(account);
                    }}
                  >
                    {t("whatsApp.rename")}
                  </Button>
                  <Button variant="link" className="store-danger" onClick={() => setUnlinking(account)}>
                    {t("whatsApp.disconnect")}
                  </Button>
                </span>
              </div>
            );
          })
        )}
      </List>
      {adding && (
        <NameDialog
          title={t("whatsApp.connect")}
          action={t("whatsApp.connect")}
          initial={accounts.length ? "" : FIRST_LABEL}
          pending={add.isPending}
          error={add.isError ? errorText(t, add.error) : null}
          onSave={(label) => add.mutate(label, { onSuccess: () => setAdding(false) })}
          onClose={() => setAdding(false)}
        />
      )}
      {renaming && (
        <NameDialog
          title={t("whatsApp.renameTitle")}
          action={t("common.save")}
          initial={renaming.label}
          pending={rename.isPending}
          error={rename.isError ? errorText(t, rename.error) : null}
          onSave={(label) => rename.mutate({ accountId: renaming.id, label }, { onSuccess: () => setRenaming(null) })}
          onClose={() => setRenaming(null)}
        />
      )}
      <Dialog
        open={unlinking !== null}
        onOpenChange={(o) => !o && setUnlinking(null)}
        title={t("whatsApp.remove.title")}
        description={t("whatsApp.remove.text")}
        closeLabel={t("common.close")}
        width={440}
      >
        <DialogFooter>
          <Button onClick={() => setUnlinking(null)}>{t("common.cancel")}</Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            disabled={remove.isPending}
            onClick={() => unlinking && remove.mutate(unlinking.id, { onSuccess: () => setUnlinking(null) })}
          >
            {t("whatsApp.disconnect")}
          </Button>
        </DialogFooter>
      </Dialog>
    </section>
  );
}
