import { oauthReturnText } from "@agenteschat/client/lib/errors";
import { Button } from "@agenteschat/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AuthShell } from "@/components/AuthLayout";

/** How long Close waits for the tab to go before offering the way back instead. */
const CLOSE_MS = 300;

/**
 * `/conectado`: the tab a sign-in through the computer opened (ADR 0299), once it ended. The page that started it
 * stays open and heard it, so this one only says how it went, with Fechar as the way out. A browser that won't let a
 * page close its tab (Firefox, after the sign-in's sites) gets a link back to agentes.chat in its place.
 */
export function ConnectedTabPage({ error }: { error?: string }) {
  const { t } = useTranslation();
  const [stays, setStays] = useState(false);
  const close = () => {
    window.close();
    setTimeout(() => setStays(true), CLOSE_MS);
  };
  return (
    <AuthShell>
      <div className="auth__form">
        <header className="auth__ask">
          <AgentAvatar name="agentes.chat" size="lg" expression={error ? undefined : "happy"} />
          <div className="auth__bubble" aria-live="polite">
            <h1 className="auth__title">{error ? oauthReturnText(t, error) : t("connectFlow.computer.tab.done")}</h1>
            {error && <p className="auth__lead">{t("connectFlow.computer.tab.back")}</p>}
          </div>
        </header>
        {stays ? (
          <Button asChild>
            <a href="/">{t("connectFlow.computer.tab.home")}</a>
          </Button>
        ) : (
          <Button onClick={close}>{t("common.close")}</Button>
        )}
      </div>
    </AuthShell>
  );
}
