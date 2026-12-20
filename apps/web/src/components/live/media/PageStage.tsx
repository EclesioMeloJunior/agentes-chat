import { cx } from "@agenteschat/ui";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { HTML_SANDBOX, usePageUrl, withShim } from "@/components/artifacts/HtmlFrame";
import { DraftMark } from "./DraftMark";
import { MediaPins } from "./MediaPins";
import type { Mark, MediaPin, StageMarks } from "./marks";

/*
 * A page in the viewer with its comments (ADR 0208): the page in its isolated frame (ADR 0019), a comment's pin on the
 * element it is about. The frame is an opaque origin, so nothing of ours reaches into it: a small script of the
 * viewer's own, after the shim, answers what we ask over `postMessage` and says what was clicked. A comment keeps the
 * element (its CSS path, its words and its markup), never a point: the pin follows the element as the page scrolls,
 * reflows or is drawn at another width.
 */

/** What the person clicked while marking: the element as the page has it. */
export interface PageMarked {
  /** Its CSS path in the page (`main > section:nth-of-type(2) > h2`), from the nearest id when there is one. */
  element: string;
  /** Its words, at most 200 characters. */
  text: string;
  /** Its markup, cut short. */
  snippet: string;
}

export interface PageHandle {
  /** Scrolls the page to an element (a comment opened, a message's line about it). */
  reveal: (element: string) => void;
}

/** An element's box in the frame's view: left, top, width, height (CSS pixels). */
type Rect = [number, number, number, number];

/**
 * The viewer's script in the page. It never acts on its own: it tracks the boxes of the elements asked for (on scroll,
 * on resize, and once a second for what moves by itself), and while marking it takes the page's presses (its links,
 * buttons and forms rest), outlines the element under the pointer and sends the one clicked. It listens only to the
 * viewer (`parent`), and everything it sends is checked there.
 */
const MARK_SCRIPT = `<script>(function(){
var marking=false,track=[],hoverEl=null,last="",raf=0;
function post(m){try{parent.postMessage(m,"*")}catch(_){}}
function okId(id){return /^[A-Za-z][\\w-]{0,63}$/.test(id)}
function pathOf(el){var parts=[];for(var n=el;n&&n.nodeType===1&&n!==document.documentElement;n=n.parentElement){
if(n===document.body){parts.unshift("body");break}
if(n.id&&okId(n.id)&&document.querySelectorAll("#"+n.id).length===1){parts.unshift("#"+n.id);break}
var name=n.localName,same=0,at=1,p=n.parentElement;
if(p){for(var c=p.firstElementChild;c;c=c.nextElementSibling){if(c.localName===name){same++;if(c===n)at=same}}}
parts.unshift(same>1?name+":nth-of-type("+at+")":name)}
return parts.join(" > ")}
function box(el){var r=el.getBoundingClientRect();return[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)]}
function find(s){try{return document.querySelector(s)}catch(_){return null}}
function at(e){var el=e.target;if(el&&el.nodeType!==1)el=el.parentElement;return !el||el===document.documentElement||el===document.body?null:el}
function send(){raf=0;var rects={};for(var i=0;i<track.length;i++){var el=find(track[i].element);rects[track[i].id]=el?box(el):null}
var m={agentesHtml:"rects",rects:rects,hover:marking&&hoverEl?box(hoverEl):null,w:innerWidth,h:innerHeight},s=JSON.stringify(m);
if(s!==last){last=s;post(m)}}
function soon(){if(!raf)raf=requestAnimationFrame(send)}
addEventListener("scroll",soon,true);addEventListener("resize",soon);setInterval(soon,1000);
function stop(e){if(marking){e.preventDefault();e.stopImmediatePropagation()}}
["pointerdown","pointerup","mousedown","mouseup","dblclick","auxclick","contextmenu","submit","dragstart"].forEach(function(k){addEventListener(k,stop,true)});
addEventListener("click",function(e){if(!marking)return;e.preventDefault();e.stopImmediatePropagation();var el=at(e);if(!el)return;
post({agentesHtml:"marked",element:pathOf(el),text:String(el.innerText||el.textContent||"").replace(/\\s+/g," ").trim().slice(0,200),snippet:String(el.outerHTML||"").slice(0,1000)})},true);
addEventListener("mousemove",function(e){if(!marking)return;var el=at(e);if(el!==hoverEl){hoverEl=el;soon()}},true);
document.addEventListener("mouseleave",function(){if(hoverEl){hoverEl=null;soon()}});
addEventListener("message",function(e){if(e.source!==parent)return;var m=e.data||{};
if(m.agentesMark==="track"&&Array.isArray(m.list)){track=m.list.slice(0,200);last="";soon()}
else if(m.agentesMark==="mode"){marking=!!m.on;document.documentElement.classList.toggle("agentes-marking",marking);if(!marking)hoverEl=null;soon()}
else if(m.agentesMark==="reveal"&&typeof m.element==="string"){var el=find(m.element);if(el)el.scrollIntoView({block:"center",behavior:"smooth"})}});
})();</script><style>html.agentes-marking,html.agentes-marking *{cursor:crosshair!important}</style>`;

const isRect = (v: unknown): v is Rect =>
  Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number" && Number.isFinite(n));
const unit = (v: number) => Math.min(1, Math.max(0, v));
const round = (v: number) => Math.round(v * 10_000) / 10_000;

/** How far inside the frame's edges a box is drawn (CSS pixels): its outline and shadow are never cut by the frame. */
const EDGE = 4;

/** An element's box as a mark over the frame (fractions of its view), or null when it is out of sight. */
function markOfRect([x, y, w, h]: Rect, view: { w: number; h: number }): Mark | null {
  if (view.w <= 2 * EDGE || view.h <= 2 * EDGE || x + w <= 0 || y + h <= 0 || x >= view.w || y >= view.h) return null;
  const left = unit(Math.max(x, EDGE) / view.w);
  const top = unit(Math.max(y, EDGE) / view.h);
  const right = unit(Math.min(x + w, view.w - EDGE) / view.w);
  const bottom = unit(Math.min(y + h, view.h - EDGE) / view.h);
  if (right - left <= 0 || bottom - top <= 0) return { x: round(left), y: round(top) };
  return { x: round(left), y: round(top), w: round(right - left), h: round(bottom - top) };
}

const DRAFT = "draft";

export function PageStage({
  html,
  title,
  marks,
  draft,
  onMark,
  onHandle,
  bar,
}: {
  html: string;
  title: string;
  marks: StageMarks;
  /** The comment being written: the element it is about, and the number it takes. */
  draft: { element: string; n: number } | null;
  onMark: (marked: PageMarked) => void;
  onHandle?: (handle: PageHandle | null) => void;
  /** The bar under the page (what a press does, and the comments' tools). */
  bar?: ReactNode;
}) {
  const { t } = useTranslation();
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const page = useMemo(() => withShim(html, MARK_SCRIPT), [html]);
  const { url, failed } = usePageUrl(page, ready);
  const [rects, setRects] = useState<Record<string, Rect | null>>({});
  const [hover, setHover] = useState<Rect | null>(null);
  const [view, setView] = useState({ w: 0, h: 0 });
  const marking = marks.tool === "comment";

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page starts over
  useEffect(() => {
    setReady(false);
    setError(null);
    setRects({});
    setHover(null);
  }, [page]);

  const tell = useCallback((message: Record<string, unknown>) => {
    try {
      frame.current?.contentWindow?.postMessage(message, "*");
    } catch {
      // A frame gone mid-way: the next "ready" asks again.
    }
  }, []);

  // The latest `onMark`, read when the page says what was clicked.
  const markNow = useRef(onMark);
  markNow.current = onMark;
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = e.data as Record<string, unknown> | null;
      if (!m || typeof m !== "object") return;
      if (m.agentesHtml === "ready") setReady(true);
      else if (m.agentesHtml === "error" && typeof m.message === "string") setError(m.message.slice(0, 300));
      else if (m.agentesHtml === "rects") {
        const w = typeof m.w === "number" && Number.isFinite(m.w) ? m.w : 0;
        const h = typeof m.h === "number" && Number.isFinite(m.h) ? m.h : 0;
        const next: Record<string, Rect | null> = {};
        if (m.rects && typeof m.rects === "object") {
          for (const [id, rect] of Object.entries(m.rects as Record<string, unknown>).slice(0, 201)) {
            next[id] = isRect(rect) ? rect : null;
          }
        }
        setView((v) => (v.w === w && v.h === h ? v : { w, h }));
        setRects(next);
        setHover(isRect(m.hover) ? m.hover : null);
      } else if (m.agentesHtml === "marked" && typeof m.element === "string" && m.element) {
        markNow.current({
          element: m.element.slice(0, 300),
          text: typeof m.text === "string" ? m.text.slice(0, 200) : "",
          snippet: typeof m.snippet === "string" ? m.snippet.slice(0, 1_000) : "",
        });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // What the page tracks: every comment's element, and the one being written.
  const list = useMemo(() => {
    const out = marks.pins.flatMap((p) =>
      p.selection.element ? [{ id: p.message.id, element: p.selection.element }] : [],
    );
    if (draft) out.push({ id: DRAFT, element: draft.element });
    return out;
  }, [marks.pins, draft]);
  useEffect(() => {
    if (ready) tell({ agentesMark: "track", list });
  }, [ready, list, tell]);
  useEffect(() => {
    if (ready) tell({ agentesMark: "mode", on: marking });
  }, [ready, marking, tell]);

  // An element asked for before the page said it is ready is shown once it is.
  const readyNow = useRef(false);
  readyNow.current = ready;
  const revealWaiting = useRef<string | null>(null);
  useEffect(() => {
    if (!onHandle) return;
    onHandle({
      reveal: (element) => {
        if (readyNow.current) tell({ agentesMark: "reveal", element });
        else revealWaiting.current = element;
      },
    });
    return () => onHandle(null);
  }, [onHandle, tell]);
  useEffect(() => {
    if (!ready || !revealWaiting.current) return;
    tell({ agentesMark: "reveal", element: revealWaiting.current });
    revealWaiting.current = null;
  }, [ready, tell]);

  // Each comment's pin on its element's box, while it is in sight; one whose element the page lacks has none.
  const pins = useMemo(
    () =>
      marks.pins.flatMap((p): MediaPin[] => {
        const rect = rects[p.message.id];
        const mark = rect ? markOfRect(rect, view) : null;
        return mark ? [{ ...p, selection: { ...p.selection, mark } }] : [];
      }),
    [marks.pins, rects, view],
  );
  const draftRect = rects[DRAFT];
  const draftMark = draft && draftRect ? markOfRect(draftRect, view) : null;
  const hoverMark = marking && hover ? markOfRect(hover, view) : null;

  return (
    <div className="file-view file-view--image mf-viewstage mf-viewstage--page">
      <div className={cx("mf-pagebox", marking && "mf-pagebox--marking")}>
        {url && (
          <iframe
            ref={frame}
            className="artifact-html"
            src={url}
            title={t("artifacts.htmlFrame", { title })}
            sandbox={HTML_SANDBOX}
            referrerPolicy="no-referrer"
          />
        )}
        <div className="mf-pins">
          {hoverMark && (
            <span
              className="mf-area mf-area--hover"
              style={{
                left: `${hoverMark.x * 100}%`,
                top: `${hoverMark.y * 100}%`,
                width: `${(hoverMark.w ?? 0) * 100}%`,
                height: `${(hoverMark.h ?? 0) * 100}%`,
              }}
              aria-hidden="true"
            />
          )}
        </div>
        <MediaPins
          pins={pins}
          focusId={marks.focusId}
          showResolved={marks.showResolved}
          peek={!marking}
          onOpen={marks.onOpenPin}
        />
        {draft && draftMark && (
          <div className="mf-pins">
            <DraftMark mark={draftMark} n={draft.n} />
          </div>
        )}
      </div>
      {failed && <p className="small muted">{t("artifacts.htmlFailed")}</p>}
      {error && !failed && <p className="small muted">{t("artifacts.htmlError", { message: error })}</p>}
      {bar}
    </div>
  );
}
