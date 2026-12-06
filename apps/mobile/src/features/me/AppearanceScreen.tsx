import { PHONE_APP_ICON } from "@agenteschat/client/lib/app-icons";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { useOrg } from "@/providers/org";
import { GroupedList, GroupedRow, useTheme } from "@/ui";
import { router } from "@/ui/navigation";
import { AppIconPicture, useAppIconName } from "./AppIconPage";
import { useAppIcon } from "./app-icon";
import { Page } from "./parts";
import { useMePickers } from "./pickers";

/**
 * Aparência, pushed from Você: how the app looks and sounds on this phone and how conversations read, in one place, so
 * Você's preferences stay a short list. Theme and Sounds change in their row's menu; the others push their page.
 */
export function AppearancePage() {
  const { t } = useTranslation();
  const org = useOrg();
  const theme = useTheme();
  const appIcon = useAppIcon();
  const appIconName = useAppIconName(appIcon.icon ?? PHONE_APP_ICON);
  const { pickSound, pickTheme, soundValue, themeValue } = useMePickers();
  const push = (href: string) => () => router.push(href as never);
  return (
    <Page title={t("mobile.me.appearance")}>
      <View style={styles.gap} />
      <GroupedList>
        <GroupedRow
          icon={theme.scheme === "dark" ? "moon" : "sun"}
          label={t("shell.theme")}
          value={themeValue}
          menu
          onPress={pickTheme}
        />
        {/* The app icon (ADR 0179): only where this build carries the others. */}
        {appIcon.supported && appIcon.icon ? (
          <GroupedRow
            leading={<AppIconPicture icon={appIcon.icon} />}
            label={t("appIcon.title")}
            value={appIconName}
            chevron
            onPress={push("/me/app-icon")}
          />
        ) : null}
        {/* A server from before the choice sends no `chatPrefs`. */}
        {org.org?.chatPrefs !== undefined ? (
          <GroupedRow icon="text" label={t("settings.account.chat.title")} chevron onPress={push("/me/chat-look")} />
        ) : null}
        {/* Likewise: no `agentStyle` (ADR 0147). */}
        {org.org?.agentStyle !== undefined ? (
          <GroupedRow
            icon="agent"
            label={t("mobile.me.agentStyle")}
            value={
              org.org.agentStyle === "technical"
                ? t("settings.account.agentStyleTechnical")
                : t("settings.account.agentStyleSimple")
            }
            chevron
            onPress={push("/me/agent-style")}
          />
        ) : null}
        {/* What Conversas shows and in what order, kept on this phone (`useHomeLayout`). */}
        <GroupedRow icon="filter" label={t("mobile.homeLayout.title")} chevron onPress={push("/me/home-layout")} />
        <GroupedRow icon="sound" label={t("mobile.me.sounds")} value={soundValue} menu onPress={pickSound} />
      </GroupedList>
    </Page>
  );
}

const styles = StyleSheet.create({
  gap: { height: 16 },
});
