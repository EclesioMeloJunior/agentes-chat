import { useArtifact } from "@agenteschat/client";
import { useNavigate } from "@tanstack/react-router";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOrg } from "@/components/org-context";
import { SidePanel } from "@/components/SidePanel";
import { nearerEsc } from "@/hooks/useEscClose";
import type { FilePanelPlace } from "@/lib/open-param";
import { LiveFilePage, type LiveFileSearch } from "./LiveFilePage";
import "@/components/threads/threads.css";

/**
 * A live file opened from a preview in a conversation (a channel's, a DM's, a thread's), instead of on its own page,
 * so the person keeps their place there: centered over the conversation in the viewer's frame, as a picture, a video
 * or a PDF opens (`lf-sheet`, ADR 0196 addendum of 2026-12-05), its own conversation the column on its right with the
 * viewer's handle. Never a column docked beside the conversation (with the file's conversation open that made three
 * columns). It is a sheet, not the Radix dialog the viewer is: what the editor hangs from the page (a formula's
 * suggestions) stays in reach. ↗ opens the file's page, Esc or × closes it. What the editor writes in the address (a
 * sheet, a slide) stays the sheet's own. `over`: opened from inside the viewer (a document in a video's comments), it
 * is the side panel floating over the viewer, inside its dialog: closing it shows the video again.
 */
export function FilePanel({
  place,
  onClose,
  over,
}: {
  place: FilePanelPlace;
  onClose: () => void;
  over?: Element | undefined;
}) {
  const { t } = useTranslation();
  const { org } = useOrg();
  const navigate = useNavigate();
  const title = useArtifact(org.id, place.fileId).data?.title;
  const [search, setSearch] = useState<LiveFileSearch>(() => (place.version ? { v: place.version } : {}));
  const onSearch = useCallback((patch: Partial<LiveFileSearch>) => setSearch((s) => ({ ...s, ...patch })), []);
  const controls = useMemo(
    () => ({
      onClose,
      onExpand: () =>
        void navigate({
          to: "/org/$orgId/drive/$fileId",
          params: { orgId: org.id, fileId: place.fileId },
          search: { ...search, present: undefined },
        }),
    }),
    [onClose, navigate, org.id, place.fileId, search],
  );
  // From the header or the panel itself: Esc inside the editor (a cell, a shape, a selection) stays the editor's, and
  // the file's conversation closes itself first.
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented || nearerEsc(e.nativeEvent)) return;
    if (e.target instanceof Element && e.target.closest(".lf-editor, .lf-talk-inline")) return;
    e.preventDefault();
    onClose();
  };
  // The sheet takes the focus itself when it opens (`useModalSheet`), and a click on its blank parts gives it back:
  // a key there is outside the content's `onKeyDown`.
  const sheet = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const onSelf = (e: globalThis.KeyboardEvent) => {
      if (e.target !== el || e.key !== "Escape" || e.defaultPrevented || nearerEsc(e)) return;
      e.preventDefault();
      closeRef.current();
    };
    el.addEventListener("keydown", onSelf);
    return () => el.removeEventListener("keydown", onSelf);
  }, []);
  const label = title ?? t("shell.drive");
  const page = <LiveFilePage fileId={place.fileId} search={search} onSearch={onSearch} panel={controls} />;
  return (
    <SidePanel
      label={label}
      className={over ? "thread-panel--wide" : "lf-sheet"}
      panelRef={sheet}
      inAddress={!over}
      container={over}
      onClose={onClose}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Esc only, for the panel it fills */}
      <div className="lf-side__in" onKeyDown={onKey}>
        {page}
      </div>
    </SidePanel>
  );
}
