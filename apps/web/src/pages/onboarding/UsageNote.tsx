import { useAnalyticsSwitch } from "@agenteschat/client";
import { useTranslation } from "react-i18next";

/**
 * Product analytics, said where the onboarding starts (no step of its own): on from the start, in one quiet line with
 * the way to turn it off, and on again. Nothing where the server sends no analytics. `as="note"`: in a box's footer.
 */
export function UsageNote({ as = "line" }: { as?: "line" | "note" }) {
  const { t } = useTranslation();
  const usage = useAnalyticsSwitch();
  if (!usage.shown) return null;
  const words = (
    <span>
      {usage.on ? t("onboarding.flow.usage.on") : t("onboarding.flow.usage.off")} ·{" "}
      <button type="button" className="ac-link" disabled={usage.saving} onClick={() => usage.set(!usage.on)}>
        {usage.on ? t("onboarding.flow.usage.turnOff") : t("onboarding.flow.usage.turnOn")}
      </button>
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
