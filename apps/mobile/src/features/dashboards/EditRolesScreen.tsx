import { roleSeesBoard } from "@agenteschat/client";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GroupedHeader, GroupedList, GroupedRow, RoleMark, useTheme } from "@/ui";
import { goBack, PushedHeader } from "../shared/parts";
import { updateEditRoles, useEditRolesPick } from "./edit-roles";
import { useCustomRoles } from "./hooks";
import { toggledEditRoles } from "./logic";

/**
 * "Who edits › Some roles", pushed over Share or New dashboard (ADR 0135 §8): the workspace's roles to check; people
 * holding a checked one edit the board when they also see it. A role whose people don't see it is shown, faint, with
 * why, and can't be checked. Each change goes back to the form at once; "Done" goes back to it (iOS: Android's own back
 * arrow already does, and Material 3 has no word for it).
 */
export function EditRolesScreen() {
  const { t } = useTranslation();
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const roles = useCustomRoles();
  const pick = useEditRolesPick();
  // Opened with no form under it (its address on its own): nothing to pick for.
  useEffect(() => {
    if (!pick) goBack();
  }, [pick]);
  return (
    <View style={[styles.screen, { backgroundColor: c.grouped }]}>
      <PushedHeader
        title={t("dashboards.edit.label")}
        solid={false}
        grouped
        {...(DONE_WORD ? { action: { label: t("mobile.common.done"), onPress: goBack } } : {})}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.in, { paddingBottom: 24 + insets.bottom }]}
      >
        {pick ? (
          <>
            <GroupedHeader
              hint={{
                name: t("common.about", { label: t("dashboards.edit.someRoles") }),
                text: t("dashboards.edit.rolesNote"),
              }}
            >
              {/* The web's "Or people with these roles" follows its other choices; alone here it opened on an "Or". */}
              {t("dashboards.edit.someRoles")}
            </GroupedHeader>
            <GroupedList>
              {roles.map((r) => {
                const sees = roleSeesBoard(pick, r.id);
                return (
                  <GroupedRow
                    key={r.id}
                    leading={<RoleMark color={r.color} icon={r.icon} size={22} />}
                    label={r.name}
                    {...(sees ? {} : { sub: t("dashboards.edit.cantSee") })}
                    checked={pick.editRoleIds.includes(r.id)}
                    many
                    faint={!sees}
                    disabled={!sees}
                    onPress={() => updateEditRoles(toggledEditRoles(pick.editRoleIds, r.id))}
                  />
                );
              })}
            </GroupedList>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

/** A "Done" that only goes back is iOS's word; on Android the bar's back arrow is that. */
const DONE_WORD = Platform.OS !== "android";

const styles = StyleSheet.create({
  screen: { flex: 1 },
  in: { paddingHorizontal: 16, paddingTop: 4 },
});
