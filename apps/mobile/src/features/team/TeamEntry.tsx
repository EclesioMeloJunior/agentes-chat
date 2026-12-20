import { useAgentGroups } from "@agenteschat/client";
import { useTranslation } from "react-i18next";
import { LIST_AVATAR, ListRow } from "@/ui";
import { router } from "@/ui/navigation";
import { useOrgId } from "../shared/hooks";
import { Tile } from "../shared/parts";

/**
 * Agentes' way into Equipe (ADR 0148): a row of the list itself (its tile in the list's face column, its name and line,
 * a chevron since it opens a screen), saying how many setores the team has (none, only its name), never a row of its
 * own insets and sizes.
 * `divider`: the hairline above it, under the task manager's row.
 */
export function TeamEntry({ divider = false }: { divider?: boolean }) {
  const { t } = useTranslation();
  const groups = useAgentGroups(useOrgId()).data ?? [];
  const line = groups.length > 0 ? t("team.sectorsCount", { count: groups.length }) : undefined;
  return (
    <ListRow
      onPress={() => router.push("/team")}
      divider={divider}
      accessibilityRole="button"
      accessibilityLabel={[t("team.title"), line].filter(Boolean).join(", ")}
      leading={<Tile icon="members" size={LIST_AVATAR} />}
      title={t("team.title")}
      titleLines={0}
      sub={line}
      subLines={0}
      chevron
    />
  );
}
