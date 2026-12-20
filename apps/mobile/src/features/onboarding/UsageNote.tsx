import { useAnalyticsSwitch, useAuthConfig } from "@agenteschat/client";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { openLink } from "@/features/links/open-link";
import { Button, Text } from "@/ui";
import { CENTER } from "@/ui/auth/AuthScaffold";

/**
 * Product analytics, said on the first run's first page (ADR 0274), as the web's: on from the start, in one quiet line
 * with the way to turn it off, and on again; where the law asks first, a question, off until a yes. Nothing where the
 * server sends no analytics.
 */
export function UsageNote() {
  const { t } = useTranslation();
  const usage = useAnalyticsSwitch();
  const privacyUrl = useAuthConfig().data?.privacyUrl;
  if (!usage.shown) return null;
  const link = (label: string, onPress: () => void) => (
    <Text
      variant="small"
      tone="ink"
      style={{ fontWeight: "600" }}
      accessibilityRole="link"
      accessibilityLabel={label}
      suppressHighlighting
      onPress={usage.saving ? undefined : onPress}
    >
      {label}
    </Text>
  );
  if (usage.ask)
    return (
      <View style={styles.ask} accessibilityLiveRegion="polite">
        <Text variant="small" tone="muted" style={CENTER}>
          {t("onboarding.flow.usage.ask")} {privacyUrl ? link(t("auth.privacy"), () => openLink(privacyUrl)) : null}
        </Text>
        {/* A question waiting for its answer: both as buttons of one weight, no as easy as yes. */}
        <View style={styles.answers}>
          <Button
            variant="secondary"
            size="sm"
            label={t("onboarding.flow.usage.allow")}
            disabled={usage.saving}
            onPress={() => usage.set(true)}
          />
          <Button
            variant="secondary"
            size="sm"
            label={t("onboarding.flow.usage.deny")}
            disabled={usage.saving}
            onPress={() => usage.set(false)}
          />
        </View>
      </View>
    );
  return (
    <Text variant="small" tone="muted" style={CENTER} accessibilityLiveRegion="polite">
      {usage.on ? t("onboarding.flow.usage.on") : t("onboarding.flow.usage.off")}{" "}
      {link(usage.on ? t("onboarding.flow.usage.turnOff") : t("onboarding.flow.usage.turnOn"), () =>
        usage.set(!usage.on),
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  ask: { alignItems: "center", gap: 8 },
  answers: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 },
});
