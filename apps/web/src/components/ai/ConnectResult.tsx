import type { keyRefusal } from "@agenteschat/client/lib/errors";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { OpenPage } from "./AddAccountFlow";

/**
 * What connecting came to, as a screen of its own under the sky (ADR 0160, addendum of 2026-12-13): the lines under the
 * title, then what to do with it. The sky says it too: day and the team up once the AI thinks, the night and a broken
 * trail when the provider refused the key. `title`: the result's own, where the dialog's title stays the step's (the
 * plain dialog, the arrival's stage).
 */
export function ConnectResult({
  failed = false,
  title,
  lines,
  children,
}: {
  failed?: boolean;
  title?: string | undefined;
  lines: readonly string[];
  children?: ReactNode;
}) {
  return (
    <div className="ai-turn connect-result" role={failed ? "alert" : "status"}>
      {title && <p className="ai-turn__title">{title}</p>}
      {lines.map((line) => (
        <span key={line} className="ai-turn__help">
          {line}
        </span>
      ))}
      {children}
    </div>
  );
}

/**
 * A key its provider refused on its test call, nothing kept: why, in the provider's words too, and its page that fixes
 * it (a new key, credit). Trying again is the dialog's: its footer, or `children` where it has none.
 */
export function RefusedKey({
  refusal,
  title,
  children,
}: {
  refusal: NonNullable<ReturnType<typeof keyRefusal>>;
  title?: string | undefined;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <ConnectResult failed title={title} lines={[refusal.text]}>
      {(refusal.href || children) && (
        <span className="ac-acts">
          {refusal.href && (
            <OpenPage href={refusal.href}>{t("aiAccounts.add.openKeys", { site: refusal.site })}</OpenPage>
          )}
          {children}
        </span>
      )}
    </ConnectResult>
  );
}
