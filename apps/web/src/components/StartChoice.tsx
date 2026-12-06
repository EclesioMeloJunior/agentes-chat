import { useChannels, useDms, useSetStart } from "@agenteschat/client";
import { Select } from "@agenteschat/ui";
import { useTranslation } from "react-i18next";
import { useOrg } from "@/components/org-context";

/**
 * "Ao abrir o app" (ADR 0108 §4): Início, where I left off, or one of my channels, kept on the server so every device
 * follows it. A row of Settings › Account, as the phone's Você › Ao abrir o app.
 */
export function StartChoice() {
  const { t } = useTranslation();
  const { org } = useOrg();
  const channels = useChannels(org.id);
  const dms = useDms(org.id);
  const set = useSetStart(org.id);
  const dmIds = new Set((dms.data ?? []).map((d) => d.channelId));
  const options = [
    { value: "home", label: t("home.start.home") },
    { value: "last", label: t("home.start.last") },
    ...(channels.data ?? [])
      .filter((c) => c.isMember && !dmIds.has(c.id))
      .map((c) => ({ value: `c:${c.id}`, label: `#${c.name}`, group: t("home.start.channels") })),
  ];
  const start = org.start;
  const chosen = start?.page === "channel" ? `c:${start.channelId}` : (start?.page ?? "home");
  // A channel I'm no longer in opens Início: the choice says so.
  const value = options.some((o) => o.value === chosen) ? chosen : "home";
  return (
    <Select
      size="sm"
      align="end"
      aria-label={t("home.start.label")}
      value={value}
      options={options}
      onValueChange={(v) =>
        set.mutate(
          v.startsWith("c:")
            ? { page: "channel", channelId: v.slice(2) }
            : { page: v === "last" ? "last" : "home", channelId: null },
        )
      }
    />
  );
}
