import type { Agent, Artifact, TalkKind } from "@agenteschat/client";
import { keys, useFileUnread, useThreadMessages } from "@agenteschat/client";
import { mayAsk } from "@agenteschat/client/lib/audience";
import { rightHandOf } from "@agenteschat/client/lib/right-hand";
import { badgeCount } from "@agenteschat/client/lib/unread";
import { Button, CountBadge, CountChip, cx } from "@agenteschat/ui";
import { useQueryClient } from "@tanstack/react-query";
import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useOrg } from "@/components/org-context";
import { SidePanel } from "@/components/SidePanel";
import { useDirectory } from "@/hooks/useDirectory";
import { nearerEsc } from "@/hooks/useEscClose";
import { STORAGE_KEYS, storage } from "@/lib/storage";
import { ChannelSkeleton } from "@/pages/ChannelPage";
import { ThreadPage } from "@/pages/ThreadPage";
import { useChannelEvents } from "@/realtime/context";
import "@/components/threads/threads.css";
import "@/pages/issues.css";
import "./talk-grip.css";

/*
 * A live file's own conversation (ADR 0199), the task's (ADR 0145) beside a file: "Conversa 4" in the page's header
 * opens it, the app's thread panel shows it, and the file's page keeps its width for it so it never covers the file.
 */

/** From this width the conversation is a column beside the file; under it, it opens over the page like a task's. */
export const LIVE_TALK_DOCKED = "(min-width: 1100px)";

/**
 * Whether the conversation is open. Closed when the file opens, so the file has the whole width, unless it is for the
 * person (`forMe`: they came from one of its messages, or it has a mention of them): then it opens by itself, and
 * stays open until closed, even once that mention is read.
 */
export function useFileTalkColumn(forMe: boolean) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  useEffect(() => {
    if (forMe) setChosen((c) => c ?? true);
  }, [forMe]);
  const open = chosen ?? forMe;
  const toggle = useCallback(() => setChosen(!open), [open]);
  const show = useCallback(() => setChosen(true), []);
  const close = useCallback(() => setChosen(false), []);
  return { open, toggle, show, close };
}

/**
 * "Conversa 4" in the file's header (the task's `TaskConversationButton`): opens or closes the conversation. A reply I
 * haven't read there lights it like an unread channel; a mention of me adds its red number. `compact` (a narrow
 * header): its glyph and count without the word.
 */
export function FileConversationButton({
  artifact,
  open,
  compact = false,
  onToggle,
}: {
  artifact: Artifact;
  open: boolean;
  compact?: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const { org } = useOrg();
  const { unread, mentions } = useFileUnread(org.id, artifact.id);
  const count = artifact.conversation?.count ?? 0;
  return (
    <Button
      size="sm"
      variant={open ? "default" : "ghost"}
      icon="message"
      aria-pressed={open}
      aria-label={count > 0 ? t("live.conversation.toggle", { count }) : t("live.conversation.button")}
      // Narrow and nothing to count: the glyph alone, square.
      iconOnly={compact && count === 0 && mentions === 0}
      title={compact ? t("live.conversation.button") : undefined}
      className={cx("task-talk__toggle", compact && "lf-talk-toggle--glyph")}
      data-unread={unread > 0 || undefined}
      onClick={onToggle}
    >
      {!compact && t("live.conversation.button")}
      {count > 0 && <CountChip size="sm">{count}</CountChip>}
      {mentions > 0 && (
        <CountBadge
          className="task-talk__mentions"
          role="img"
          aria-label={t("shell.unreadMentions", { count: mentions })}
        >
          {badgeCount(mentions)}
        </CountBadge>
      )}
    </Button>
  );
}

/** What in the conversation changes "Conversa N": a message, an agent starting or ending its turn. */
const TALK_EVENTS: ReadonlySet<string> = new Set(["message.created", "agent.thinking", "agent.run", "run.finished"]);
/** A burst of them (an agent's steps) reads the file once. */
const TALK_REFRESH_MS = 1000;

/**
 * While the file's page is open, "Conversa N" stays true with the conversation closed (ADR 0199 §6): its channel's
 * events read the file's summary (`Artifact.conversation`) again, once per burst.
 */
export function useFileTalkLive(artifactId: string, channelId: string | null | undefined) {
  const { org } = useOrg();
  const qc = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useChannelEvents(channelId ?? "", Boolean(channelId), (event) => {
    if (!TALK_EVENTS.has(event.type) || timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void qc.invalidateQueries({ queryKey: keys.artifact(org.id, artifactId), exact: true });
    }, TALK_REFRESH_MS);
  });
}

/**
 * The conversation itself: the thread panel at its root (`useFileConversation` makes it on first use; the skeleton
 * until then). Docked, it hangs from the work area at the page's right (the page keeps that width:
 * `.lf-page[data-talk]`), never over the file, and Esc closes it only from inside it, so the editor keeps its own Esc.
 * Not docked, it is the task's panel over the page.
 */
export function FileConversationPanel({
  kind,
  rootId,
  docked,
  inline = false,
  focusMessageId,
  onClose,
}: {
  kind: TalkKind;
  rootId: string | null;
  docked: boolean;
  /** The file is in a panel beside a conversation: its own conversation is a column inside that panel. */
  inline?: boolean;
  focusMessageId?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const label = t(`live.conversation.title.${kind}` as "live.conversation.title.file");
  const body = rootId ? (
    <ThreadPage threadId={rootId} focusMessageId={focusMessageId} onClose={onClose} escInside={docked || inline} />
  ) : (
    <ChannelSkeleton thread panel />
  );
  // First, before the composer's own keys, as a panel's Esc is (`useEscClose`), but only from inside it.
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented || nearerEsc(e.nativeEvent)) return;
    e.preventDefault();
    onClose();
  };
  if (inline) {
    return (
      <aside className="lf-talk-inline" aria-label={label} onKeyDownCapture={onKey}>
        {body}
      </aside>
    );
  }
  if (!docked) {
    return (
      <SidePanel label={label} onClose={onClose}>
        {body}
      </SidePanel>
    );
  }
  // Hung from the work area (the page's own box runs an entrance that would hold a fixed panel inside it).
  const work = document.querySelector<HTMLElement>(".shell__work");
  return createPortal(
    <>
      {work && <TalkGrip work={work} />}
      <aside className="thread-panel lf-talk" aria-label={label} onKeyDownCapture={onKey}>
        {body}
      </aside>
    </>,
    work ?? document.body,
  );
}

/** The docked conversation's narrowest width, and its widest (and never more than half the window). */
export const TALK_MIN = 340;
export const TALK_MAX = 720;
/** An arrow key's step. */
const TALK_STEP = 16;
const talkMax = () => Math.max(TALK_MIN, Math.min(TALK_MAX, Math.round(window.innerWidth / 2)));

/** What a grip sizes: the panel it measures, the length on the work area it sets, and that length's bounds. */
export interface GripDock {
  /** The custom property on the work area that holds the panel's width. */
  prop: string;
  /** Where the person's width is kept (`.<user id>.<org id>` after it). */
  key: string;
  /** The panel, a child of the work area. */
  panel: string;
  min: number;
  max: (work: HTMLElement) => number;
  /** The width when the person never dragged it; null leaves it to the stylesheet. */
  fallback: (work: HTMLElement) => number | null;
}

/** A file's conversation docked beside it (the page's, or the viewer's beside a picture, a video or a PDF). */
const TALK_DOCK: GripDock = {
  prop: "--lf-talk-w",
  key: STORAGE_KEYS.liveTalkWidth,
  panel: ":scope > .lf-talk, :scope > .viewer-talk",
  min: TALK_MIN,
  max: talkMax,
  fallback: () => null,
};

/** A live file's panel beside a conversation: at least this wide, and it leaves the conversation at least this. */
export const SIDE_MIN = 420;
const SIDE_CHAT_MIN = 360;
/** Its share of the work area until the person drags it. */
const SIDE_SHARE = 0.6;
const sideMax = (work: HTMLElement) => Math.max(SIDE_MIN, work.clientWidth - SIDE_CHAT_MIN);

/** A live file opened from a preview, in the panel beside the conversation (`FilePanel`). */
export const SIDE_DOCK: GripDock = {
  prop: "--lf-side-w",
  key: STORAGE_KEYS.liveSideWidth,
  panel: ":scope > .lf-side",
  min: SIDE_MIN,
  max: sideMax,
  fallback: (work) => clampTo(SIDE_DOCK, work, work.clientWidth * SIDE_SHARE),
};

/** A width within what `dock` allows in `work` now. */
export const clampTo = (dock: GripDock, work: HTMLElement, width: number) =>
  Math.round(Math.min(dock.max(work), Math.max(dock.min, width)));

/**
 * The handle on a docked panel's left edge (ADR 0199): dragged, the panel takes that width and what is beside it
 * follows as it moves; ←/→ change it a step, Home and End go to the narrowest and the widest, a double click gives
 * back the default. The width is the person's, kept per person and workspace, and set on `work`: the page's work area,
 * whose right padding keeps the page clear of it, or the viewer's body beside a picture, a video or a PDF (ADR 0208),
 * whose column follows it. `dock`: which panel (a file's conversation by default, `SIDE_DOCK` a file beside a
 * conversation). `className` places it there.
 */
export function TalkGrip({
  work,
  className,
  dock = TALK_DOCK,
}: {
  work: HTMLElement;
  className?: string;
  dock?: GripDock;
}) {
  const { t } = useTranslation();
  const { org, me } = useOrg();
  const key = `${dock.key}.${me.user.id}.${org.id}`;
  const [saved, setSaved] = useState<number | null>(() => readWidth(storage.get(key)));
  const [shown, setShown] = useState<number | null>(null);
  const drag = useRef<{ pointer: number; x: number; from: number; to: number } | null>(null);
  const frame = useRef(0);
  const clamp = (width: number) => clampTo(dock, work, width);
  const now = () => panelWidth(work, dock);
  const show = (width: number | null) => showWidth(work, dock, width);

  // The person's width while docked (within what the window allows now, again as it resizes); the default after.
  // Before the first paint, so the panel never shows at another width first.
  useLayoutEffect(() => {
    const apply = () => {
      if (drag.current) return;
      showWidth(work, dock, saved === null ? dock.fallback(work) : clampTo(dock, work, saved));
      setShown(panelWidth(work, dock));
    };
    apply();
    window.addEventListener("resize", apply);
    return () => {
      window.removeEventListener("resize", apply);
      cancelAnimationFrame(frame.current);
      showWidth(work, dock, null);
    };
  }, [saved, work, dock]);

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
    // The handle is the panel's left edge: leftwards widens it.
    const to = clamp(d.from + d.x - e.clientX);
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
      e.key === "ArrowLeft"
        ? now() + TALK_STEP
        : e.key === "ArrowRight"
          ? now() - TALK_STEP
          : e.key === "Home"
            ? dock.min
            : e.key === "End"
              ? dock.max(work)
              : null;
    if (next === null) return;
    e.preventDefault();
    const width = clamp(next);
    show(width);
    save(width);
  };
  const label = t("live.conversation.resize");
  return (
    // biome-ignore lint/a11y/useSemanticElements: a separator that moves is a control with a value, which `hr` is not.
    <div
      className={cx("lf-talk-grip", className)}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={shown ?? undefined}
      aria-valuemin={dock.min}
      aria-valuemax={dock.max(work)}
      title={t("live.conversation.resizeHint")}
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

/** The docked panel's width on screen now. */
const panelWidth = (work: HTMLElement, dock: GripDock) =>
  Math.round(work.querySelector<HTMLElement>(dock.panel)?.getBoundingClientRect().width ?? dock.min);

/** Sets the panel's width on the work area (its width and the room kept for it). */
function showWidth(work: HTMLElement, dock: GripDock, width: number | null) {
  if (width === null) work.style.removeProperty(dock.prop);
  else work.style.setProperty(dock.prop, `${width}px`);
}

/** A stored width, or null for none (or one that isn't a width). */
function readWidth(value: string | null): number | null {
  const width = value === null ? Number.NaN : Number(value);
  return Number.isFinite(width) && width > 0 ? Math.round(width) : null;
}

/**
 * The file's agent (ADR 0199), whom "Pedir ao Atlas" calls: the one that made it, else the last agent that spoke in
 * its conversation, else the workspace's right hand; only one this person may ask. Null: none.
 */
export function useFileAgent(artifact: Pick<Artifact, "createdBy" | "conversation"> | null | undefined): Agent | null {
  const { org } = useOrg();
  const dir = useDirectory(org.id);
  const talk = artifact?.conversation ?? null;
  const messages = useThreadMessages(org.id, talk?.channelId, talk?.rootId ?? "");
  const askable = (id: string | null | undefined) => {
    const agent = id ? dir.agentById.get(id) : undefined;
    return agent && !agent.former && mayAsk(org, agent) ? agent : null;
  };
  if (!artifact) return null;
  if (artifact.createdBy.type === "agent") {
    const maker = askable(artifact.createdBy.id);
    if (maker) return maker;
  }
  const spoke = [...(messages.data ?? [])].reverse().find((m) => m.author.type === "agent" && askable(m.author.id));
  if (spoke) return askable(spoke.author.id);
  const wrote = [...(talk?.participants ?? [])].reverse().find((p) => p.type === "agent" && askable(p.id));
  if (wrote) return askable(wrote.id);
  return askable(rightHandOf(dir.agents)?.id) ?? dir.agents.find((a) => askable(a.id)) ?? null;
}
