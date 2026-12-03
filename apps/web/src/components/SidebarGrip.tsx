import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOrg } from "@/components/org-context";
import { STORAGE_KEYS, storage } from "@/lib/storage";

/** The sidebar's default width, its narrowest and its widest: a team's (the tool column and the list) and a personal one's. */
export const SIDEBAR_WIDTHS = {
  team: { base: 320, min: 272, max: 480 },
  personal: { base: 272, min: 232, max: 440 },
} as const;
/** An arrow key's step. */
const STEP = 16;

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
 * The handle on the sidebar's right edge, as the docked conversation's (ADR 0199): dragged, the sidebar takes that width
 * as it moves; ←/→ change it a step, Home and End go to the narrowest and the widest, a double click gives back the
 * default. The width is the person's, kept per person and workspace in this browser, and set on the sidebar as
 * `--sidebar-w` (layout.css). Not on the rail, the tablet's floating sidebar or the phone's drawer.
 */
export function SidebarGrip({ personal }: { personal: boolean }) {
  const { t } = useTranslation();
  const { org, me } = useOrg();
  const { base, min, max } = SIDEBAR_WIDTHS[personal ? "personal" : "team"];
  const key = `${STORAGE_KEYS.sidebarWidth}.${me.user.id}.${org.id}`;
  const [saved, setSaved] = useState<number | null>(() => readWidth(storage.get(key)));
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; x: number; from: number; to: number } | null>(null);
  const frame = useRef(0);
  const clamp = (width: number) => clampTo(width, min, max);
  const nav = () => ref.current?.closest<HTMLElement>(".sidebar") ?? null;
  const show = (width: number | null) => showOn(nav(), width);
  const now = () => Math.round(nav()?.getBoundingClientRect().width ?? base);

  // The person's width, before the first paint (no jump from the default); the default again when the grip goes.
  useLayoutEffect(() => {
    const sidebar = ref.current?.closest<HTMLElement>(".sidebar");
    if (!drag.current) showOn(sidebar, saved === null ? null : clampTo(saved, min, max));
    return () => showOn(sidebar, null);
  }, [saved, min, max]);

  const save = (width: number | null) => {
    if (width === null) storage.remove(key);
    else storage.set(key, String(width));
    setSaved(width);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const from = now();
    drag.current = { pointer: e.pointerId, x: e.clientX, from, to: from };
    e.currentTarget.dataset.active = "";
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    // The handle is the sidebar's right edge: rightwards widens it.
    const to = clamp(d.from + e.clientX - d.x);
    if (to === d.to) return;
    d.to = to;
    e.currentTarget.setAttribute("aria-valuenow", String(to));
    // One layout a frame, however fast the pointer reports.
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => show(to));
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    delete e.currentTarget.dataset.active;
    cancelAnimationFrame(frame.current);
    if (d.to === d.from) return;
    show(d.to);
    save(d.to);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next =
      e.key === "ArrowRight"
        ? now() + STEP
        : e.key === "ArrowLeft"
          ? now() - STEP
          : e.key === "Home"
            ? min
            : e.key === "End"
              ? max
              : null;
    if (next === null) return;
    e.preventDefault();
    const width = clamp(next);
    show(width);
    save(width);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a separator that moves is a control with a value, which `hr` is not.
    <div
      ref={ref}
      className="sidebar__resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("shell.resizeSidebar")}
      aria-valuenow={saved === null ? base : clamp(saved)}
      aria-valuemin={min}
      aria-valuemax={max}
      title={t("shell.resizeSidebarHint")}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => save(null)}
      onKeyDown={onKeyDown}
    />
  );
}
