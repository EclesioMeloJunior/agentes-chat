import {
  AGENT_ARROW,
  CURSOR_MARKS,
  type CursorSpot,
  cursorTagFlips,
  cursorTagLifts,
  glideMs,
  glidePoint,
  glideStart,
  pixelCells,
} from "@agenteschat/client";
import { actionTone } from "@agenteschat/ui/agent/engine";
import style from "../../web/src/components/browser/agent-cursor.css?inline";

/** The web app's cursor, drawn in the same closed shadow tree as the takeover button. */
export function pageCursor(root: ShadowRoot, name: string, face: HTMLCanvasElement, color: string) {
  const css = new CSSStyleSheet();
  css.replaceSync(style);
  root.adoptedStyleSheets = [css];
  const layer = document.createElement("span");
  layer.className = "brw-cur-layer";
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = `position:fixed;inset:0;pointer-events:none;--cursor:${actionTone(color)};--site-paper:white;--text-xs:12px;--space-1:4px;font-family:system-ui,sans-serif;direction:ltr`;
  const pointer = document.createElement("span");
  const who = document.createElement("span");
  who.className = "brw-cur__who";
  const portrait = document.createElement("span");
  portrait.className = "brw-cur__face";
  const small = document.createElement("canvas");
  small.width = small.height = face.width;
  small.getContext("2d")?.drawImage(face, 0, 0);
  small.className = "brw-cur__look";
  portrait.append(small);
  const label = document.createElement("b");
  label.textContent = name;
  who.append(portrait, label);
  const pixels = (rows: readonly string[]) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", String(rows[0]?.length || 0));
    svg.setAttribute("height", String(rows.length));
    svg.setAttribute("shape-rendering", "crispEdges");
    for (const { x, y, kind } of pixelCells(rows)) {
      const cell = document.createElementNS(svg.namespaceURI, "rect");
      cell.setAttribute("x", String(x));
      cell.setAttribute("y", String(y));
      cell.setAttribute("width", "1.02");
      cell.setAttribute("height", "1.02");
      cell.setAttribute("class", `brw-cur__${kind}`);
      svg.append(cell);
    }
    return svg;
  };
  const arrow = pixels(AGENT_ARROW);
  arrow.classList.add("brw-cur__arrow");
  const mark = document.createElement("span");
  pointer.append(arrow, mark, who);
  layer.append(pointer);
  root.append(layer);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let timer = 0;
  let previous: CursorSpot | null = null;
  let ring: HTMLElement | undefined;
  const clear = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    ring?.remove();
    layer.style.display = "none";
  };
  clear();
  function point(target: HTMLElement | null, gesture: "click" | "type" | "read" | "up" | "down", waiting: boolean) {
    clear();
    const scrolling = gesture === "up" || gesture === "down";
    const icon = gesture === "type" ? "caret" : scrolling ? "scroll" : undefined;
    mark.className = icon ? `brw-cur__mark is-${icon}` : "";
    mark.replaceChildren(...(icon ? [pixels(CURSOR_MARKS[icon])] : []));
    mark.style.rotate = gesture === "up" ? "180deg" : "";
    const start = performance.now();
    const w = Math.max(1, innerWidth);
    const h = Math.max(1, innerHeight);
    const position = () => {
      const rect = target?.getBoundingClientRect();
      if (
        rect &&
        (!target?.isConnected ||
          !rect.width ||
          !rect.height ||
          rect.bottom <= 0 ||
          rect.top >= innerHeight ||
          rect.right <= 0 ||
          rect.left >= innerWidth)
      )
        return null;
      return rect
        ? {
            x: Math.min(innerWidth - 12, Math.max(0, rect.left + rect.width * 0.78)) / w,
            y: Math.min(innerHeight - 18, Math.max(0, rect.top + rect.height * 0.68)) / h,
          }
        : previous && !scrolling
          ? previous
          : { x: 0.86, y: 0.44 };
    };
    const end = position();
    if (!end) return;
    const from = glideStart(previous, end);
    const distance = Math.hypot(end.x - from.x, ((end.y - from.y) * h) / w);
    const duration = reduced.matches || document.hidden || distance < 0.005 ? 0 : glideMs(distance);
    pointer.className = "brw-cur";
    let lastPosition = "";
    const draw = () => {
      const dest = position();
      if (!dest || !root.host.isConnected) return clear();
      const progress = duration ? Math.min(1, (performance.now() - start) / duration) : 1;
      previous = progress < 1 ? glidePoint(from, dest, progress, h / w) : dest;
      const x = Math.round(previous.x * w);
      const y = Math.round(previous.y * h);
      const transform = `translate(${x}px,${y}px)`;
      if (lastPosition !== transform) {
        lastPosition = transform;
        pointer.style.transform = transform;
        pointer.style.left = pointer.style.top = "0";
        pointer.classList.toggle("is-flip", cursorTagFlips(x, innerWidth));
        pointer.classList.toggle("is-lift", cursorTagLifts(y, innerHeight));
      }
      if (progress < 1 || waiting) frame = requestAnimationFrame(draw);
      else {
        if (gesture === "click" && !reduced.matches) {
          ring = document.createElement("span");
          ring.className = "brw-cur-ring";
          ring.style.left = `${x}px`;
          ring.style.top = `${y}px`;
          layer.append(ring);
          pointer.classList.add("is-press");
        }
        timer = window.setTimeout(
          () => {
            pointer.classList.remove("is-press");
            pointer.classList.add("is-idle");
            timer = window.setTimeout(clear, 900);
          },
          gesture === "click" ? 180 : 500,
        );
      }
    };
    layer.style.display = "block";
    draw();
    // Even if the worker is interrupted, a prompt never owns the page indefinitely.
    if (waiting) timer = window.setTimeout(clear, 120_000);
    return duration;
  }
  return { point, clear };
}
