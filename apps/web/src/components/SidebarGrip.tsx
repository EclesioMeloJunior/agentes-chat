import { ResizeHandle } from "@agenteschat/ui";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOrg } from "@/components/org-context";
import { STORAGE_KEYS, storage } from "@/lib/storage";

/** The sidebar's default width, its narrowest and its widest: a team's (the tool column and the list) and a personal one's. */
export const SIDEBAR_WIDTHS = {
  team: { base: 320, min: 272, max: 480 },
  personal: { base: 272, min: 232, max: 440 },
} as const;

const readWidth = (raw: string | null) => {
  const n = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const clampTo = (width: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, width)));
/** Sets the sidebar's width (`--sidebar-w`), or gives it back to the default. */
function showOn(sidebar: HTMLElement | null | undefined, width: number | null) {
  if (!sidebar) return;
  if (width === null) sidebar.style.removeProperty("--sidebar-w");
  else sidebar.style.setProperty("--sidebar-w", `${width}px`);
}

/**
 * The handle on the sidebar's right edge (the kit's `ResizeHandle`), as the docked conversation's (ADR 0199): dragged,
 * the sidebar takes that width as it moves; ←/→ change it a step, Home and End go to the narrowest and the widest, a
 * double click gives back the default. The width is the person's, kept per person and workspace in this browser, and
 * set on the sidebar as `--sidebar-w` (layout.css). Not on the rail, the tablet's floating sidebar or the phone's
 * drawer.
 */
export function SidebarGrip({ personal }: { personal: boolean }) {
  const { t } = useTranslation();
  const { org, me } = useOrg();
  const { base, min, max } = SIDEBAR_WIDTHS[personal ? "personal" : "team"];
  const key = `${STORAGE_KEYS.sidebarWidth}.${me.user.id}.${org.id}`;
  const [saved, setSaved] = useState<number | null>(() => readWidth(storage.get(key)));
  const ref = useRef<HTMLDivElement>(null);
  const nav = () => ref.current?.closest<HTMLElement>(".sidebar") ?? null;

  // The person's width, before the first paint (no jump from the default); the default again when the grip goes.
  useLayoutEffect(() => {
    const sidebar = ref.current?.closest<HTMLElement>(".sidebar");
    showOn(sidebar, saved === null ? null : clampTo(saved, min, max));
    return () => showOn(sidebar, null);
  }, [saved, min, max]);

  const save = (width: number | null) => {
    if (width === null) storage.remove(key);
    else storage.set(key, String(width));
    setSaved(width);
  };
  return (
    <ResizeHandle
      ref={ref}
      axis="x"
      variant="edge"
      className="sidebar__resize"
      value={saved === null ? base : clampTo(saved, min, max)}
      min={min}
      max={max}
      measure={() => nav()?.getBoundingClientRect().width ?? base}
      onResize={(width) => showOn(nav(), width)}
      onCommit={save}
      onReset={() => save(null)}
      label={t("shell.resizeSidebar")}
      title={t("shell.resizeSidebarHint")}
    />
  );
}
