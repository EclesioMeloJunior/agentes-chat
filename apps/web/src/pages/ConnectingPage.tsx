import type { MachineAccountKind } from "@agenteschat/client";
import { Button, ProviderLogo } from "@agenteschat/ui";
import { useTranslation } from "react-i18next";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AuthShell } from "@/components/AuthLayout";

/**
 * The sign-in's tab while the computer looks up the provider's page: the opener sends it there (`sendSignInTab`), or
 * closes it and says why in the dialog. Fechar is the way out if the opener never does. A named account's maker shows
 * its official mark before the title; agentes.chat's face, writing, is the one saying it.
 */
export function ConnectingPage({ kind }: { kind?: MachineAccountKind }) {
  const { t } = useTranslation();
  return (
    <AuthShell>
      <div className="auth__form">
        <header className="auth__ask">
          <AgentAvatar name="agentes.chat" size="lg" state="writing" />
          <div className="auth__bubble" aria-live="polite">
            {kind ? (
              <h1 className="auth__title ac-iconline">
                <ProviderLogo id={kind} size="chip" />
                {t("connectAi.popup.title", { name: t(`aiAccounts.connect.${kind}`) })}
              </h1>
            ) : (
              <h1 className="auth__title">{t("connectAi.popup.any")}</h1>
            )}
          </div>
        </header>
        <Button onClick={() => window.close()}>{t("common.close")}</Button>
      </div>
    </AuthShell>
  );
}
