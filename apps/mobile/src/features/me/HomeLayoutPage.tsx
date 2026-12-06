import { useChannels } from "@agenteschat/client";
import { canTalk } from "@agenteschat/client/lib/audience";
import { rightHandOf } from "@agenteschat/client/lib/right-hand";
import { isPersonal, modeKey } from "@agenteschat/client/lib/workspace-mode";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { readValueSync, STORED } from "@/lib/storage";
import { useOrg } from "@/providers/org";
import { GroupedFooter, GroupedHeader, GroupedList, GroupedRow } from "@/ui";
import { ReorderList } from "@/ui/ReorderList";
import {
  DEFAULT_LAYOUT,
  type HomePart,
  isDefaultLayout,
  LAST_PART,
  movePart,
  setShown,
  shows,
} from "../chats/home-layout";
import { homeViewOf } from "../chats/logic";
import { setHomeLayout, useHomeLayout } from "../chats/useHomeLayout";
import { AgentFace } from "../shared/Face";
import { useDirectory, useOrgId } from "../shared/hooks";
import { Page } from "./parts";

type Item = HomePart | typeof LAST_PART;

/** The right hand's face before its field's switch, the size of a row's icon tile. */
const FACE = 30;

/**
 * Personalizar Conversas, pushed from Você › Preferências, a part's held header or a team's view menu: the right hand's
 * field under the title, on or off; then Conversas' parts, each with its switch and the handle that moves it
 * (`ReorderList`, as the AI accounts' order). Recentes (Seções, in that view) always shows: it is the list of
 * conversations. Other channels, for an administrator who has some, can be hidden and always stands last. "Voltar ao
 * padrão" once anything changed. Kept on this phone (`useHomeLayout`), shown on Conversas at once.
 */
export function HomeLayoutPage() {
  const { t } = useTranslation();
  const layout = useHomeLayout();
  const orgId = useOrgId();
  const { org } = useOrg();
  const dir = useDirectory();
  const rightHand = rightHandOf(dir.agents);
  const field = rightHand && canTalk(rightHand) ? rightHand : null;
  const others = (useChannels(orgId).data ?? []).some((c) => c.seenAsAdmin);
  const sectors = !isPersonal(org) && homeViewOf(readValueSync(STORED.homeView)) === "sectors";
  const items: Item[] = others ? [...layout.order, LAST_PART] : [...layout.order];
  const labelOf = (item: Item): string => {
    if (item === "continue") return t("recents.title");
    if (item === "widgets") return t("dashboards.home");
    if (item === "pinned") return t("mobile.chats.favorites");
    if (item === "recent") return sectors ? t("mobile.chats.view.sections") : t("mobile.chats.recent");
    return t(modeKey(org, "shell.otherChannels"));
  };
  return (
    <Page title={t("mobile.homeLayout.title")}>
      {field ? (
        <>
          <GroupedHeader>{t("mobile.homeLayout.top")}</GroupedHeader>
          <GroupedList>
            <GroupedRow
              leading={<AgentFace agentId={field.id} size={FACE} live={false} />}
              label={t("mobile.homeLayout.field", { name: field.name })}
              sub={t("mobile.homeLayout.fieldHint", { name: field.name })}
              toggle={layout.field}
              onPress={() => setHomeLayout({ ...layout, field: !layout.field })}
            />
          </GroupedList>
        </>
      ) : (
        <View style={styles.gap} />
      )}
      <GroupedHeader>{t("mobile.homeLayout.parts")}</GroupedHeader>
      <GroupedList>
        <ReorderList
          items={items}
          keyOf={(item) => item}
          movable={layout.order.length}
          onMove={(from, to) => setHomeLayout(movePart(layout, from, to))}
          handleLabel={(item) => t("mobile.homeLayout.move", { name: labelOf(item) })}
          renderItem={(item) =>
            item === "recent" ? (
              <GroupedRow label={labelOf(item)} value={t("mobile.homeLayout.always")} />
            ) : (
              <GroupedRow
                label={labelOf(item)}
                {...(item === "widgets" ? { sub: t("mobile.homeLayout.widgetsHint") } : {})}
                toggle={shows(layout, item)}
                onPress={() => setHomeLayout(setShown(layout, item, !shows(layout, item)))}
              />
            )
          }
        />
      </GroupedList>
      <GroupedFooter>{t("mobile.homeLayout.hint")}</GroupedFooter>
      {isDefaultLayout(layout) ? null : (
        <>
          <View style={styles.reset} />
          <GroupedList>
            <GroupedRow label={t("mobile.homeLayout.reset")} accent onPress={() => setHomeLayout(DEFAULT_LAYOUT)} />
          </GroupedList>
        </>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  gap: { height: 14 },
  // "Voltar ao padrão" alone, a block's step under the footer.
  reset: { height: 28 },
});
