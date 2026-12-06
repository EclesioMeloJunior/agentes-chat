/**
 * Settings › This computer on the main window's app layer (ADR 0265 §6): the kit's dialog over the workspace's page,
 * its sections (`DialogSections`) in a list beside the page: Overview, Folders and tools, Server on this computer (only
 * while the app runs it), Activity and App settings. The head holds the title, the open section's actions and ×; the
 * page scrolls under it. The workspace's own settings stay on its page. ×, a press outside, Esc and ⌘W close it;
 * without the site behind it (offline, its server down, signed out) it stays, and a row on top says what waits for the
 * connection. Everything about this computer acts
 * through its own runners and the app; nothing is granted from the site.
 */
import { Button, Dialog, DialogSections, SettingRow } from "@agenteschat/ui";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useHost, useSnapshot } from "../../app";
import { homeServer, serverName } from "../../control/server";
import { type Home, orgName, pairedHomes } from "../../control/store";
import { type UpdateCheck, useLocalServer, useUpdateCheck } from "../../hooks";
import type { LayerSection, LayerState } from "../../host/types";
import { type Essentials, useEssentials } from "../../ui/essentials";
import { HeadActions, hintFor } from "../../ui/settings";
import { Access } from "./Access";
import { Activity } from "./Activity";
import { rowsNeedingYou } from "./AlwaysOn";
import { AppSettings } from "./AppSettings";
import { Overview } from "./Overview";
import { ServerHere } from "./Server";
import { sectionFor, sectionsOf } from "./sections";
import "./settings.css";

/** The site's part of the layer's state, kept current (`layer://state`). */
function useLayerSite(): LayerState["site"] {
  const host = useHost();
  const [site, setSite] = useState<LayerState["site"]>({ there: false, org: null });
  useEffect(() => {
    let live = true;
    let seq = -1;
    const take = (state: LayerState) => {
      if (!live || state.seq < seq) return;
      seq = state.seq;
      setSite(state.site);
    };
    const off = host.onLayer(take);
    host
      .layerState()
      .then(take)
      .catch(() => {});
    return () => {
      live = false;
      off();
    };
  }, [host]);
  return site;
}

/** The server the window opens now (`servers.json`), read again when asked. */
function useCurrentServer(): [string | null, () => void] {
  const host = useHost();
  const [current, setCurrent] = useState<string | null>(null);
  const read = useCallback(() => {
    void host
      .servers()
      .then((l) => setCurrent(l.current))
      .catch(() => {});
  }, [host]);
  useEffect(read, [read]);
  return [current, read];
}

/** What every section draws from, computed once for the screen. */
export interface SettingsContext {
  homes: Home[];
  essentials: Essentials;
  update: UpdateCheck;
  /** The workspace whose page is there (its invite page). */
  org: string | null;
  siteThere: boolean;
  /** Moves the site to one of its pages and steps the layer aside (only paths the site listed, or its settings). */
  siteGo: (path: string) => void;
  /** The row the route asked for (`focus`) while the person hasn't picked a section themselves. */
  focus?: string;
  /** Opens a section on one of its rows, as a route would (the Overview's way to reach's chooser). */
  show: (section: LayerSection, focus?: string) => void;
}

/**
 * `section`/`focus`: what the layer's route asks for; `shownAt`: the layer's `seq` when it was put on screen, a new one
 * is the settings shown again (the asked section, a fresh update check).
 */
export function Settings({ section, focus, shownAt }: { section?: LayerSection; focus?: string; shownAt?: number }) {
  const { t } = useTranslation();
  const host = useHost();
  const snap = useSnapshot();
  const local = useLocalServer();
  const update = useUpdateCheck(false);
  const site = useLayerSite();
  const [current, readCurrent] = useCurrentServer();
  const homes = pairedHomes(snap);
  const essentials = useEssentials(update.state, homes);
  const needs = rowsNeedingYou(essentials.list);
  const shown = sectionsOf({
    works: homes.length > 0,
    server: local.run || (local.installed === "app" && local.owner),
  });
  const [asked, setAsked] = useState(() => ({ section, focus }));
  const [picked, setPicked] = useState<LayerSection | null>(null);
  // The head's own line, where a section puts its actions (`PageHead`).
  const [acts, setActs] = useState<HTMLSpanElement | null>(null);
  const open = picked && shown.includes(picked) ? picked : sectionFor(asked, shown);

  // Shown again, maybe on another section or row (the site's rows, the popover's menu).
  const firstShown = useRef(shownAt);
  const again = useRef(() => {});
  again.current = () => {
    setAsked({ section, focus });
    setPicked(null);
    void update.check();
    readCurrent();
    essentials.reread();
  };
  useEffect(() => {
    if (shownAt === undefined || shownAt === firstShown.current) return;
    firstShown.current = shownAt;
    again.current();
  }, [shownAt]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again when the server here's address moves, or it leaves
  useEffect(readCurrent, [local.run, local.publicUrl]);

  // The asked row, brought into view once its section drew it. No ring: a ring is for keyboard focus alone.
  const askedFocus = picked ? undefined : asked.focus;
  // biome-ignore lint/correctness/useExhaustiveDependencies: again once another section drew its rows
  useEffect(() => {
    // The site's and the popover's row names are plain words (main_window.rs checks them).
    if (!askedFocus || !/^[a-z]+$/i.test(askedFocus)) return;
    let tries = 0;
    const timer = setInterval(() => {
      const el = document.querySelector<HTMLElement>(`[data-focus="${askedFocus}"]`);
      if (!el && ++tries < 20) return;
      clearInterval(timer);
      el?.scrollIntoView?.({ block: "center" });
    }, 100);
    return () => clearInterval(timer);
  }, [askedFocus, open]);

  // With no site behind it, ⌘W keeps the settings (the layer's own keys would step it aside onto nothing). Esc is the
  // dialog's own.
  useEffect(() => {
    if (site.there) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "w" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) e.preventDefault();
    };
    // Before the layer's own keys, which take a key whose default was prevented as handled.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [site.there]);

  // The workspace the window opens, by its name when this computer works for it; else its server.
  const awayName =
    (current && homes.find((h) => homeServer(h) === current && orgName(h))?.status?.org?.name) ||
    (current ? serverName(current) : null);
  const siteGo = (path: string) => void host.siteGo(path).catch(() => {});
  const show = (id: LayerSection, rowFocus?: string) => {
    setPicked(null);
    setAsked({ section: id, focus: rowFocus });
  };
  const ctx: SettingsContext = {
    homes,
    essentials,
    update,
    org: site.there ? site.org : null,
    siteThere: site.there,
    siteGo,
    focus: askedFocus,
    show,
  };

  let body: ReactNode;
  if (open === "folders") body = <Access />;
  else if (open === "server") body = <ServerHere ctx={ctx} />;
  else if (open === "activity") body = <Activity />;
  else if (open === "app") body = <AppSettings ctx={ctx} />;
  else body = <Overview ctx={ctx} />;

  const sections = shown.map((id) => ({
    value: id,
    label:
      id === "overview" && needs > 0 ? (
        <>
          {t(`desktop.settings.nav.${id}`)}
          <span className="dk-sx__dot">
            <span className="ac-visually-hidden">{t("desktop.settings.nav.needs", { count: needs })}</span>
          </span>
        </>
      ) : (
        t(`desktop.settings.nav.${id}`)
      ),
  }));

  return (
    <>
      {host.platform === "mac" && <WindowDrag />}
      <Dialog
        open
        // With the site behind it a press outside, Esc and × step it aside; without it there is nothing under it, so it
        // stays (and shows no ×).
        onOpenChange={(next) => !next && site.there && void host.hideLayer().catch(() => {})}
        title={t("desktop.settings.nav.thisDevice")}
        size="lg"
        className={site.there ? "dk-sx" : "dk-sx dk-sx--stay"}
        onEscapeKeyDown={(e) => {
          if (e.target instanceof Element && e.target.closest("[data-own-escape]")) e.preventDefault();
        }}
        actions={HEAD_ACTIONS.has(open) ? <span ref={setActs} className="dk-sx__acts" /> : undefined}
      >
        <DialogSections
          label={t("desktop.settings.nav.label")}
          sections={sections}
          value={open}
          onValueChange={(id) => {
            setPicked(id);
            setAsked({ section: id, focus: undefined });
          }}
        >
          <HeadActions.Provider value={acts}>
            <TopOnChange value={open} />
            <div className="dk-page">
              {!site.there && awayName && (
                <SettingRow
                  title={t("desktop.settings.away.title", { name: awayName })}
                  hint={hintFor(
                    t,
                    t("desktop.settings.away.title", { name: awayName }),
                    t("desktop.settings.away.body"),
                  )}
                >
                  <Button size="sm" onClick={() => current && void host.chooseServer(current).catch(() => {})}>
                    {t("desktop.common.retry")}
                  </Button>
                </SettingRow>
              )}
              {body}
            </div>
          </HeadActions.Provider>
        </DialogSections>
      </Dialog>
    </>
  );
}

/** The sections whose actions sit on the dialog's head, beside ×. */
const HEAD_ACTIONS: ReadonlySet<LayerSection> = new Set(["activity", "server"]);

/** Another section starts at its top, not where the last one was scrolled to. */
function TopOnChange({ value }: { value: string }) {
  const mark = useRef<HTMLSpanElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again on each section
  useEffect(() => {
    mark.current?.closest(".ac-dialog__page")?.scrollTo?.({ top: 0 });
  }, [value]);
  return <span ref={mark} hidden />;
}

/**
 * A Mac: the window's top 48pt still drags it while the dialog is up, as the site's own title bar does. Over the scrim,
 * and its press never reaches the dialog as a press outside.
 */
function WindowDrag() {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const stop = (e: Event) => e.stopPropagation();
    el.addEventListener("pointerdown", stop);
    return () => el.removeEventListener("pointerdown", stop);
  }, []);
  return <div ref={strip} className="dk-sx__drag" data-tauri-drag-region />;
}
