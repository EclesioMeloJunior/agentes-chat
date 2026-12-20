import { Button } from "@agenteschat/ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AuthFrame } from "@/components/AuthLayout";
import { navigateAway } from "@/lib/navigate";

/**
 * A plain line in the sign-in screen's calm look: opening, ended, or a load that failed. `mark`: the official mark of
 * the app the page is about, before its title. With no title, only `children`: a card that says it all itself.
 */
export function Said({
  title,
  lead,
  busy,
  mark,
  children,
}: {
  title?: string;
  lead?: string;
  busy?: boolean;
  mark?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <AuthFrame languages={false}>
      <div className="auth__form">
        {title && (
          <header className="auth__ask">
            <AgentAvatar name="agentes.chat" size="lg" state={busy ? "writing" : undefined} />
            <div className="auth__bubble" key={title} aria-live="polite">
              <h1 className={mark ? "auth__title ac-iconline" : "auth__title"}>
                {mark}
                {title}
              </h1>
              {lead && <p className="auth__lead">{lead}</p>}
            </div>
          </header>
        )}
        {children && <div className="auth__step">{children}</div>}
      </div>
    </AuthFrame>
  );
}

/** The end of a connect page: what it connected, and the way back to the chat. */
export function ConnectedSaid({ title, data }: { title: string; data: { surface: string; backUrl: string } }) {
  const { t } = useTranslation();
  return (
    <Said title={title} lead={t("surface.view.connected.lead")}>
      {data.backUrl && data.surface ? (
        <Button variant="primary" size="lg" block onClick={() => navigateAway(data.backUrl)}>
          {t("surface.view.secret.back", { surface: data.surface })}
        </Button>
      ) : undefined}
    </Said>
  );
}
