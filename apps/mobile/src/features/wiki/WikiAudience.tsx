import {
  useRoles,
  useSetWikiFolderAudience,
  useWikiAction,
  useWikiFolderAudience,
  useWikiPage,
  type WikiFolderAudience,
} from "@agenteschat/client";
import { isEveryone, sortRoles } from "@agenteschat/client/lib/roles";
import {
  OPEN_WIKI_ACCESS,
  type WikiAccess,
  type WikiAccessDraft,
  type WikiLevel,
  wikiAccessDraft,
  wikiAccessLimited,
  wikiAccessOf,
  wikiBaseLevels,
  wikiRowCap,
} from "@agenteschat/client/lib/wiki";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { GroupedFooter, GroupedList, GroupedRow, RoleMark, SkeletonList, useToast } from "@/ui";
import { router } from "@/ui/navigation";
import { useFailed } from "../routines/hooks";
import { Gap, SettingsPage } from "../settings/parts";
import { AccessList, type AccessListRow } from "../shared/AccessList";
import { Face } from "../shared/Face";
import { LoadFailed } from "../shared/FirstUse";
import { useDirectory, useOrgId } from "../shared/hooks";
import { successHaptic } from "../shared/parts";

/**
 * "Acesso" to a wiki page or folder (ADR 0023 addenda), the web's dialog as a screen on the shared `AccessList`: a level
 * for everyone and one per role, person and agent. Administrators always read and edit. Inside a limited folder it can only be
 * narrower.
 */
export function WikiAudienceScreen({ slug, folder }: { slug?: string; folder?: string }) {
  const orgId = useOrgId();
  const page = useWikiPage(orgId, slug ?? null);
  // "" is the wiki's root: every page and folder.
  const info = useWikiFolderAudience(orgId, folder ?? "", folder !== undefined);
  const p = slug ? page.data : undefined;
  if (folder !== undefined) {
    if (!info.data) return <Waiting folder={folder} failed={info.isError} retry={() => void info.refetch()} />;
    const { own, above } = info.data;
    return <Form key={folder} folder={folder} initial={own ?? above ?? OPEN_WIKI_ACCESS} above={above} />;
  }
  if (!p) return <Waiting failed={page.isError} retry={() => void page.refetch()} />;
  return (
    <Form
      key={p.id}
      slug={p.slug}
      inFolder={p.folder}
      initial={{
        audience: p.audience ?? null,
        agentIds: p.agentIds ?? null,
        editors: p.editors ?? null,
        agentEditorIds: p.agentEditorIds ?? null,
      }}
      above={p.folderAudience ?? null}
    />
  );
}

/**
 * The screen while what it edits loads: its bar and title from the first frame, the rows' shape under them, or what
 * went wrong and the way to ask again.
 */
function Waiting({ folder, failed, retry }: { folder?: string; failed: boolean; retry: () => void }) {
  const { t } = useTranslation();
  return (
    <SettingsPage title={folder === "" ? t("wiki.audienceRootTitle") : t("wiki.audience")}>
      {failed ? <LoadFailed onRetry={retry} /> : <SkeletonList rows={4} />}
    </SettingsPage>
  );
}

/** The levels a row walks through: edits or not beside "everyone can view", or each one it may reach. */
const rowLevels = (base: WikiLevel, cap: WikiLevel): WikiLevel[] =>
  base === "view" ? ["view", "edit"] : cap === "edit" ? ["none", "view", "edit"] : ["none", "view"];

function Form({
  slug,
  folder,
  inFolder,
  initial,
  above,
}: {
  slug?: string;
  folder?: string;
  inFolder?: string;
  initial: WikiAccess;
  above: WikiFolderAudience | null;
}) {
  const { t } = useTranslation();
  const orgId = useOrgId();
  const toast = useToast();
  const failed = useFailed();
  const dir = useDirectory();
  const roles = useRoles(orgId);
  const action = useWikiAction(orgId);
  const saveFolder = useSetWikiFolderAudience(orgId);
  const [draft, setDraft] = useState<WikiAccessDraft>(() => wikiAccessDraft(initial));
  const cap = useMemo(() => wikiAccessDraft(above ?? OPEN_WIKI_ACCESS), [above]);
  const done = (title: string) => {
    successHaptic();
    toast({ title });
    router.back();
  };
  const save = () => {
    const access = wikiAccessOf(draft);
    if (folder !== undefined) {
      saveFolder.mutate(
        { folder, access },
        {
          onSuccess: () =>
            done(wikiAccessLimited(access) ? t("wiki.audienceFolderSaved") : t("wiki.audienceFolderOpened")),
          onError: failed,
        },
      );
    } else if (slug) {
      action.mutate(
        { type: "audience", slug, access },
        {
          onSuccess: () => done(wikiAccessLimited(access) ? t("wiki.audienceSaved") : t("wiki.audienceOpened")),
          onError: failed,
        },
      );
    }
  };
  const levelName = (level: WikiLevel) =>
    t(
      level === "edit"
        ? "wiki.audienceLevelEdit"
        : level === "view"
          ? "wiki.audienceLevelView"
          : "wiki.audienceLevelNone",
    );
  const row = (
    group: "roles" | "users" | "agentRows",
    base: WikiLevel,
    rowCap: WikiLevel,
    key: string,
    icon: "shield" | "person",
    label: string,
    hint?: string,
  ): AccessListRow<WikiLevel> => {
    const level = draft[group][key] ?? "none";
    const baseKey = group === "agentRows" ? "agents" : "people";
    // With everyone editing, a tap adds them, and adding someone means limiting it: "everyone" drops until Salvar.
    if (base === "edit") {
      return {
        key,
        icon,
        label,
        ...(hint ? { hint } : {}),
        level: "none",
        levels: ["none", rowCap === "edit" ? "edit" : "view"],
        action: t("wiki.audienceAddRow"),
        onChange: (next) => setDraft((d) => ({ ...d, [baseKey]: "none", [group]: { ...d[group], [key]: next } })),
      };
    }
    return {
      key,
      icon,
      label,
      ...(hint ? { hint } : {}),
      // With everyone viewing, a row is only "this one edits too".
      level: base === "view" && level !== "edit" ? "view" : level,
      levels: rowLevels(base, rowCap),
      onChange: (next) => setDraft((d) => ({ ...d, [group]: { ...d[group], [key]: next } })),
    };
  };
  const base = (key: "people" | "agents", label: string, icon: "person"): AccessListRow<WikiLevel> => ({
    key,
    icon,
    label,
    level: draft[key],
    levels: [...wikiBaseLevels(cap[key])].reverse(),
    onChange: (next) => setDraft((d) => ({ ...d, [key]: next })),
  });
  const roleList = sortRoles((roles.data?.roles ?? []).filter((r) => !isEveryone(r))).filter(
    (r) => wikiRowCap(cap.people, cap.roles[r.id]) !== "none",
  );
  const agents = dir.agents.filter((a) => wikiRowCap(cap.agents, cap.agentRows[a.id]) !== "none");
  const pending = action.isPending || saveFolder.isPending;
  return (
    // Who sees and edits, as every access screen: groups on the grouped gray, Salvar in the bar.
    <SettingsPage
      title={folder === "" ? t("wiki.audienceRootTitle") : t("wiki.audience")}
      action={{ label: t("common.save"), onPress: save, disabled: pending }}
      busy={pending}
    >
      {/* A folder's reach is said (it covers the pages under it); a page's screen needs no words over its lists. */}
      {folder !== undefined ? (
        <GroupedFooter>{folder ? t("wiki.audienceFolderText") : t("wiki.audienceRootText")}</GroupedFooter>
      ) : null}
      {above ? (
        <GroupedFooter>
          {above.folder ? t("wiki.audienceInFolder", { folder: above.folder }) : t("wiki.audienceInRoot")}
        </GroupedFooter>
      ) : null}
      <Gap />
      {/* The access lists keep their own 16 at the sides, as on Vault's access: out of the page's padding. */}
      <View style={styles.bleed}>
        <AccessList
          levelName={levelName}
          rows={[
            base("people", t("wiki.audienceEveryone"), "person"),
            base("agents", t("wiki.audienceAgentsAll"), "person"),
          ]}
        />
        <AccessList
          title={t("wiki.audienceRoles")}
          levelName={levelName}
          rows={roleList.map((r) => ({
            ...row("roles", draft.people, wikiRowCap(cap.people, cap.roles[r.id]), r.id, "shield", r.name),
            leading: <RoleMark color={r.color} icon={r.icon} size={24} />,
          }))}
        />
        <AccessList
          title={t("wiki.audiencePeople")}
          levelName={levelName}
          // Each with its face, as the file's Share: the same person glyph on every row named no one.
          rows={[...dir.memberById.values()].map((m) => ({
            ...row("users", draft.people, "edit", m.userId, "person", m.name, m.email),
            leading: <Face who={{ type: "person", id: m.userId }} size={26} live={false} />,
          }))}
        />
        <AccessList
          title={t("wiki.audienceAgents")}
          levelName={levelName}
          rows={agents.map((a) => ({
            ...row("agentRows", draft.agents, wikiRowCap(cap.agents, cap.agentRows[a.id]), a.id, "person", a.name),
            leading: <Face who={{ type: "agent", id: a.id }} size={26} live={false} />,
          }))}
        />
      </View>
      <GroupedFooter>{t("wiki.audienceEditNote")}</GroupedFooter>
      {inFolder ? (
        <>
          <Gap />
          <GroupedList>
            <GroupedRow
              icon="archive"
              label={t("wiki.audienceUseFolder", { folder: inFolder })}
              chevron
              onPress={() => router.push({ pathname: "/wiki-audience", params: { folder: inFolder } })}
            />
          </GroupedList>
        </>
      ) : null}
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  bleed: { marginHorizontal: -16 },
});
