import { useGithubAccess } from "@agenteschat/client";
import { orgAccessChange } from "@agenteschat/client/lib/connected";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { Button, GroupedFooter, GroupedHeader, GroupedList, GroupedRow } from "@/ui";
import { useOrgId } from "../shared/hooks";

/**
 * The organizations GitHub lets us reach, on Reconectar: its sign-in asks about them only the first time, so more of
 * them are granted on its own page (how, behind the header's ⓘ). Back from there, this says what changed.
 */
export function GithubOrgs() {
  const { t } = useTranslation();
  const orgId = useOrgId();
  const access = useGithubAccess(orgId);
  const [before, setBefore] = useState<readonly string[] | null>(null);
  const orgs = access.data?.orgs ?? null;
  const manageUrl = access.data?.manageUrl;
  const change = before && orgs && !access.isFetching ? orgAccessChange(t, before, orgs) : null;
  const title = t("connectFlow.githubOrgs.title");
  return (
    <>
      <GroupedHeader
        {...(manageUrl
          ? { hint: { name: t("common.about", { label: title }), text: t("connectFlow.githubOrgs.lead") } }
          : {})}
      >
        {title}
      </GroupedHeader>
      {access.isPending ? null : (
        <GroupedList>
          <GroupedRow
            label={
              orgs === null
                ? t("connectFlow.githubOrgs.failed")
                : orgs.length > 0
                  ? orgs.join(", ")
                  : t("connectFlow.githubOrgs.none")
            }
            labelLines={0}
            {...(orgs === null
              ? {
                  action: { label: t("common.retry"), onPress: () => void access.refetch() },
                  disabled: access.isFetching,
                }
              : {})}
          />
        </GroupedList>
      )}
      {change ? <GroupedFooter>{change}</GroupedFooter> : null}
      {manageUrl ? (
        <View style={styles.open}>
          <Button
            variant="secondary"
            wide
            label={t("connectFlow.githubOrgs.open")}
            onPress={async () => {
              if (orgs) setBefore(orgs);
              await WebBrowser.openBrowserAsync(manageUrl);
              await access.refetch();
            }}
          />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({ open: { paddingTop: 16 } });
