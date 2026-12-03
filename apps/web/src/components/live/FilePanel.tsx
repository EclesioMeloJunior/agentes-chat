import { useArtifact } from "@agenteschat/client";
import { useMatchMedia } from "@agenteschat/ui";
import { useNavigate } from "@tanstack/react-router";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useOrg } from "@/components/org-context";
import { SidePanel } from "@/components/SidePanel";
import { nearerEsc } from "@/hooks/useEscClose";
import type { FilePanelPlace } from "@/lib/open-param";
import { LIVE_TALK_DOCKED, SIDE_DOCK, TalkGrip } from "./FileConversation";
import { LiveFilePage, type LiveFileSearch } from "./LiveFilePage";
import "@/components/threads/threads.css";
import "./talk-grip.css";

/**
 * A live file opened from a preview in a conversation (a channel's, a DM's, a thread's over it), in a panel beside
 * that conversation instead of on its own page, so the person keeps their place there. On a wide window it docks the
 * way the file's own conversation docks beside its page: a card hung from the work area, the conversation still in use
 * beside it, about 60% of the width and sized by the same handle (`SIDE_DOCK`). Narrower, it is the wide side panel
 * over the conversation. The file's own conversation opens inside it, ↗ opens the file's page, Esc or × closes it.
 * What the editor writes in the address (a sheet, a slide) stays the panel's own.
 */
export function FilePanel({ place, onClose }: { place: FilePanelPlace; onClose: () => void }) {
  const { t } = useTranslation();
  const { org } = useOrg();
  const navigate = useNavigate();
  const wide = useMatchMedia(LIVE_TALK_DOCKED);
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
    if (wide || !el) return;
    const onSelf = (e: globalThis.KeyboardEvent) => {
      if (e.target !== el || e.key !== "Escape" || e.defaultPrevented || nearerEsc(e)) return;
      e.preventDefault();
      closeRef.current();
    };
    el.addEventListener("keydown", onSelf);
    return () => el.removeEventListener("keydown", onSelf);
  }, [wide]);
  const label = title ?? t("shell.drive");
  const page = <LiveFilePage fileId={place.fileId} search={search} onSearch={onSearch} panel={controls} />;
  if (!wide) {
    return (
      <SidePanel label={label} className="thread-panel--wide" panelRef={sheet} inAddress onClose={onClose}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: Esc only, for the panel it fills */}
        <div className="lf-side__in" onKeyDown={onKey}>
          {page}
        </div>
      </SidePanel>
    );
  }
  // Hung from the work area, as the file's docked conversation is: the work area keeps its width on its right.
  const work = document.querySelector<HTMLElement>(".shell__work");
  return createPortal(
    <>
      {work && <TalkGrip work={work} dock={SIDE_DOCK} className="lf-talk-grip--side" />}
      <aside className="thread-panel lf-side" aria-label={label} onKeyDown={onKey}>
        {page}
      </aside>
    </>,
    work ?? document.body,
  );
}
