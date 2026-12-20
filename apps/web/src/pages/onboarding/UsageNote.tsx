import { useAnalyticsSwitch, useAuthConfig } from "@agenteschat/client";
import { Button } from "@agenteschat/ui";
import { useTranslation } from "react-i18next";

/**
 * Product analytics, said where the onboarding starts (no step of its own): on from the start, in one quiet line with
 * the way to turn it off, and on again; where the law asks first, a question, off until a yes. Nothing where the server sends no analytics. `as="note"`: in a box's footer.
 */
export function UsageNote({ as = "line" }: { as?: "line" | "note" }) {
  const { t } = useTranslation();
  const usage = useAnalyticsSwitch();
  const privacyUrl = useAuthConfig().data?.privacyUrl;
  if (!usage.shown) return null;
  const choice = (on: boolean, label: string) => (
    <button type="button" className="ac-link" disabled={usage.saving} onClick={() => usage.set(on)}>
      {label}
    </button>
  );
  const words = usage.ask ? (
    <span className="onb-usage__ask">
      <span>
        {t("onboarding.flow.usage.ask")}{" "}
        {privacyUrl ? (
          // Beside the onboarding, which keeps its answers.
          <a className="ac-link onb-usage__privacy" href={privacyUrl} target="_blank" rel="noreferrer">
            {t("auth.privacy")}
          </a>
        ) : null}
      </span>
      {/* A question waiting for its answer: both as buttons of one weight, no as easy as yes. */}
      <span className="ac-acts">
        <Button size="sm" disabled={usage.saving} onClick={() => usage.set(true)}>
          {t("onboarding.flow.usage.allow")}
        </Button>
        <Button size="sm" disabled={usage.saving} onClick={() => usage.set(false)}>
          {t("onboarding.flow.usage.deny")}
        </Button>
      </span>
    </span>
  ) : (
    <span>
      {usage.on ? t("onboarding.flow.usage.on") : t("onboarding.flow.usage.off")} ·{" "}
      {choice(!usage.on, usage.on ? t("onboarding.flow.usage.turnOff") : t("onboarding.flow.usage.turnOn"))}
    </span>
  );
  return as === "note" ? (
    <span className="onbx__note onb-usage" aria-live="polite">
      {words}
    </span>
  ) : (
    <p className="onb-usage" aria-live="polite">
      {words}
    </p>
  );
}
