import { useAnalyticsSwitch } from "@agenteschat/client";
import { useTranslation } from "react-i18next";
import { Text } from "@/ui";
import { CENTER } from "@/ui/auth/AuthScaffold";

/**
 * Product analytics, said on the first run's first page (ADR 0274), as the web's: on from the start, in one quiet line
 * with the way to turn it off, and on again. Nothing where the server sends no analytics.
 */
export function UsageNote() {
  const { t } = useTranslation();
  const usage = useAnalyticsSwitch();
  if (!usage.shown) return null;
  const action = usage.on ? t("onboarding.flow.usage.turnOff") : t("onboarding.flow.usage.turnOn");
  return (
    <Text variant="small" tone="muted" style={CENTER} accessibilityLiveRegion="polite">
      {usage.on ? t("onboarding.flow.usage.on") : t("onboarding.flow.usage.off")}{" "}
      <Text
        variant="small"
        tone="ink"
        style={{ fontWeight: "600" }}
        accessibilityRole="link"
        accessibilityLabel={action}
        suppressHighlighting
        onPress={usage.saving ? undefined : () => usage.set(!usage.on)}
      >
        {action}
      </Text>
    </Text>
  );
}
