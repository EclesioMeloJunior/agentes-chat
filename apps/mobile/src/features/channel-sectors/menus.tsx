import { useChannels, useDuplicateChannel, useMuteChannel } from "@agenteschat/client";
import { errorText } from "@agenteschat/client/lib/errors";
import { managesChannel } from "@agenteschat/client/lib/permissions";
import { modeKey } from "@agenteschat/client/lib/workspace-mode";
import { useCallback, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Platform } from "react-native";
import { useOrg } from "@/providers/org";
import { useToast } from "@/ui";
import { router } from "@/ui/navigation";
import type { ConversationRow } from "../chats/logic";
import { usePins } from "../chats/pins";
import { chatHref } from "../links/logic";
import { useDirectory, useMeId, useOrgId } from "../shared/hooks";
import { SheetTitle } from "../shared/PromptForm";
import { ActionList, ChannelTile } from "../shared/parts";
import { useSheet } from "../shared/SheetHost";
import { sectorHref } from "./logic";

const NO_CHANNELS: never[] = [];

/**
 * Android's swipe on a row does only its side's first action (the pin), so a channel's "Mute" or "Unmute" is in its long
 * press there, right after the pin. iOS's swipe still has it beside the pin, and its menu stays as it was.
 */
const MUTE_IN_MENU = Platform.OS === "android";

/** One of a row's long press actions: the app's sheet shows `icon`, iOS's own menu the SF Symbol `symbol`. */
export interface RowAction {
  key: "pin" | "mute" | "move" | "duplicate";
  icon: "star" | "mute" | "list" | "copy";
  symbol: "star" | "star.slash" | "speaker.slash" | "folder" | "plus.square.on.square";
  label: string;
  run: () => void;
}

/**
 * The long press of a conversation on the home (its row, or its face on the strip of Favoritos), as a short sheet:
 * "Adicionar aos favoritos" or "Tirar dos favoritos" (a channel, an agent's or a person's DM), on Android a channel's
 * "Mute" or "Unmute" (`MUTE_IN_MENU`), a channel's "Mover para a seção", the person's own sections (ADR 0260), and
 * "Duplicar canal" for who manages it. The same actions fill iOS's own menu under the conversation's preview.
 */
export function useRowMenus() {
  const { t } = useTranslation();
  const orgId = useOrgId();
  const sheet = useSheet();
  const channels = useChannels(orgId).data ?? NO_CHANNELS;
  // Every row asks for its channel: by id, made once per list.
  const channelsById = useMemo(() => new Map(channels.map((c) => [c.id, c])), [channels]);
  const dir = useDirectory();
  const pins = usePins();
  const { org } = useOrg();
  const meId = useMeId();
  const toast = useToast();
  const duplicate = useDuplicateChannel(orgId);
  const { mutate: muteChannel } = useMuteChannel(orgId);
  // What a row pins or takes off (a channel, an agent's or a person's DM); null for one that has no pin, or a channel
  // not in the list.
  const pinOf = (r: ConversationRow) => {
    if (r.kind === "channel")
      return channelsById.has(r.channelId) ? { kind: "channels" as const, id: r.channelId } : null;
    if (r.kind === "dm")
      return { kind: r.with.type === "agent" ? ("agents" as const) : ("people" as const), id: r.with.id };
    return null;
  };
  // What a row's long press offers: add it to Favoritos or take it off, silence a channel or bring its sound back (on
  // Android), and move a channel to one of my sections. The same list fills the app's sheet and iOS's own menu.
  const rowActions = (r: ConversationRow): RowAction[] => {
    const channel = r.kind === "channel" ? channelsById.get(r.channelId) : undefined;
    const pin = pinOf(r);
    if (!pin) return [];
    const pinned = pins.isPinned(pin.kind, pin.id);
    const muted = r.kind === "channel" && r.muted === true;
    return [
      {
        key: "pin",
        icon: "star",
        symbol: pinned ? "star.slash" : "star",
        label: pinned ? t("sidebarFavorites.remove") : t("sidebarFavorites.add"),
        run: () => pins.toggle(pin.kind, pin.id),
      },
      ...(MUTE_IN_MENU && channel
        ? [
            {
              key: "mute" as const,
              icon: "mute" as const,
              symbol: "speaker.slash" as const,
              label: t(muted ? "mobile.chats.swipe.unmute" : "mobile.chats.swipe.mute"),
              run: () => muteChannel({ channelId: channel.id, muted: !muted }),
            },
          ]
        : []),
      ...(channel
        ? [
            {
              key: "move" as const,
              icon: "list" as const,
              symbol: "folder" as const,
              label: t("sidebarSections.moveTo"),
              run: () => router.push(sectorHref(channel.id)),
            },
          ]
        : []),
      ...(channel && managesChannel(channel, meId, org)
        ? [
            {
              key: "duplicate" as const,
              icon: "copy" as const,
              symbol: "plus.square.on.square" as const,
              label: t("channel.duplicate"),
              run: () =>
                duplicate.mutate(channel.id, {
                  onSuccess: ({ channel: copy, left }) => {
                    toast({
                      title: t(modeKey(org, "channel.duplicated"), { channel: copy.name }),
                      ...(left > 0 ? { subtitle: t("channel.duplicatedLeft", { count: left }) } : {}),
                    });
                    router.push(chatHref(copy.id));
                  },
                  onError: (e) => toast({ title: errorText(t, e), icon: "x" }),
                }),
            },
          ]
        : []),
    ];
  };
  const rowMenu = (r: ConversationRow) => {
    const actions = rowActions(r);
    if (actions.length === 0) return;
    const channel = r.kind === "channel" ? channelsById.get(r.channelId) : undefined;
    sheet.open(
      <>
        <SheetTitle
          {...(channel ? { leading: <ChannelTile channelId={channel.id} size={40} /> } : {})}
          title={channel ? `#${channel.name}` : r.kind === "dm" ? dir.nameOf(r.with) : ""}
        />
        <ActionList
          items={actions.map((a) => ({
            key: a.key,
            icon: a.icon,
            label: a.label,
            onPress: () => {
              sheet.close();
              a.run();
            },
          }))}
        />
      </>,
    );
  };
  // One function for every render (the rows are memoized), always running the latest menu.
  const latest = useRef({ rowMenu, rowActions });
  latest.current = { rowMenu, rowActions };
  const openRowMenu = useCallback((r: ConversationRow) => latest.current.rowMenu(r), []);
  const rowActionsOf = useCallback((r: ConversationRow) => latest.current.rowActions(r), []);
  // The swipe's words for a row: its menu's pin action's, without making the whole menu; null: none.
  const pinLabelOf = (r: ConversationRow) => {
    const pin = pinOf(r);
    if (!pin) return null;
    return pins.isPinned(pin.kind, pin.id) ? t("sidebarFavorites.remove") : t("sidebarFavorites.add");
  };
  return { openRowMenu, rowActionsOf, pinLabelOf };
}

/** Whether I may change this channel (its ⋯ sheet shows "reply in threads" then): who manages it, its creator. */
export function useMovesChannel(channelId: string) {
  const orgId = useOrgId();
  const { org } = useOrg();
  const meId = useMeId();
  const channel = useChannels(orgId).data?.find((c) => c.id === channelId);
  return channel ? managesChannel(channel, meId, org) : false;
}
