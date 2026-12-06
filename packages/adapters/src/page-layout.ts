/**
 * A screen laid out by a browser (ADR 0276): what the server sends the runner (`browser.layout`), what the page's
 * reader returns, and what a capture of the agent's tab returns (`browser.snapshot`). Shared by the server and the
 * runner bundle, so this file imports nothing. Positions and sizes are CSS pixels from the page's top-left corner.
 */

export const PAGE_LAYOUT_LIMITS = {
  /** The markup, in characters. */
  html: 400_000,
  /** The viewport's width. */
  minWidth: 200,
  maxWidth: 2000,
  /** The page's height, given or laid out. */
  maxHeight: 20_000,
  /** Pieces the reader returns at most; the rest are left out and named. */
  nodes: 4000,
  /** Fonts sent with a layout, all together (base64 counts its own length). */
  fontChars: 5_000_000,
  /** Pictures a layout places. */
  pictures: 60,
  /** A layout's whole time on the computer. */
  seconds: 20,
} as const;

/** A font the page loads as `@font-face` from data (no network in the layout's page). */
export interface PageFont {
  /** The family the markup names. */
  family: string;
  /** A weight or a range, as `@font-face` takes it: "400", "100 900". */
  weight: string;
  style: "normal" | "italic";
  format: "woff2" | "woff" | "truetype" | "opentype";
  /** The file, base64. */
  data: string;
}

/** `browser.layout`: what to lay out. */
export interface PageLayoutRequest {
  /** The markup: a fragment or a whole page, its style sheets included. */
  html: string;
  /** The viewport's width. */
  width: number;
  /** The viewport's height (what `100vh` is); the page is as tall as its content, at least this. */
  height?: number;
  fonts: PageFont[];
  /** What the page's text is drawn in when the markup says nothing: the canvas's text font and color. */
  base: { family: string; size: number; color: string };
  /**
   * The pictures' natural sizes by the address the markup gives them (`<img src>`): the page gets a placeholder of
   * that size in each one's place (it has no network), and the reader names the picture by that address.
   */
  pictures?: Record<string, { w: number; h: number }>;
}

export interface PageRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PageShadow {
  x: number;
  y: number;
  blur: number;
  /** "#rrggbb" or "#rrggbbaa". */
  color: string;
}

export type PageLineStyle = "solid" | "dashed" | "dotted";

/**
 * Every node names its element (`el`): its place among the elements of `PageLayout.source` in document order (0 is
 * the first element in it), or -1 for the page itself. Colors are "#rrggbb", or "#rrggbbaa" when not opaque.
 */
interface PageNodeBase {
  el: number;
  box: PageRect;
  /** The element's opacity times its ancestors', when under 1. */
  opacity?: number;
}

/** A box with a look: a background, a border on all four sides alike, a radius or a shadow. */
export interface PageBoxNode extends PageNodeBase {
  kind: "box";
  fill?: string;
  /** A linear gradient's first and last colors, and its angle in degrees (CSS's: 180 is top to bottom). */
  gradient?: { from: string; to: string; angle: number };
  border?: { width: number; color: string; style: PageLineStyle };
  /** The largest corner radius. */
  radius?: number;
  shadow?: PageShadow;
}

/** One side's border, or an `<hr>`: a line from (x, y) to (x + w, y + h). */
export interface PageLineNode extends PageNodeBase {
  kind: "line";
  color: string;
  width: number;
  style: PageLineStyle;
}

/** A run of text with its marks, where they differ from its text's. */
export interface PageTextRun {
  /** "\n" where the browser broke the line. */
  text: string;
  family?: string;
  size?: number;
  weight?: number;
  italic?: boolean;
  color?: string;
  underline?: boolean;
  strike?: boolean;
  /** Letter spacing in px. */
  tracking?: number;
  caps?: boolean;
  /** An https, http or mailto address the words link to. */
  link?: string;
  /** A color behind the words (an inline element's background). */
  highlight?: string;
}

/**
 * The text of one element that lays out its own lines (a paragraph, a title, a label, a button's words): its box is
 * its lines' extent, its look its element's, its runs where they differ. A text the browser cut with an ellipsis is
 * the visible part and "…".
 */
export interface PageTextNode extends PageNodeBase {
  kind: "text";
  runs: PageTextRun[];
  family: string;
  size: number;
  weight: number;
  italic?: boolean;
  color: string;
  align: "left" | "center" | "right";
  /** In px. */
  lineHeight: number;
  /** Letter spacing in px. */
  tracking?: number;
  caps?: boolean;
  /** How many lines the browser drew. */
  lines: number;
}

/** A picture: `src` is the address the markup gave it (a key of `PageLayoutRequest.pictures`, or another address). */
export interface PageImageNode extends PageNodeBase {
  kind: "image";
  src: string;
  fit: "cover" | "contain" | "fill";
  radius?: number;
  alt?: string;
}

/** An inline `<svg>` as markup, its `currentColor` resolved to the color around it. */
export interface PageSvgNode extends PageNodeBase {
  kind: "svg";
  svg: string;
}

export type PageNode = PageBoxNode | PageLineNode | PageTextNode | PageImageNode | PageSvgNode;

/** An element of the source: the element it sits in (-1: none), its tag, and its id or `data-name` when it has one. */
export interface PageElement {
  parent: number;
  tag: string;
  name?: string;
}

/** What the page drew, bottom to top. */
export interface PageLayout {
  /** The page's size: the viewport's width, its content's height (at least the viewport's height when given). */
  width: number;
  height: number;
  /** The page's own background (its body's or its root's), when it has one. */
  background?: string;
  /**
   * The markup as the browser read it: the body's content, with the head's style sheets moved in front of it. The
   * elements are numbered in it (`PageNode.el`), and it is what the screen keeps (ADR 0276 §2).
   */
  source: string;
  elements: PageElement[];
  nodes: PageNode[];
  /** What was left out or changed, a few words each. */
  notes: string[];
}

/** `browser.snapshot`: the agent's current tab as markup a layout reads again (ADR 0276 §3). */
export interface PageSnapshot {
  /** The page's elements with the style rules that match them, images at absolute addresses, no scripts. */
  html: string;
  /** The tab's viewport. */
  width: number;
  height: number;
  url: string;
  title?: string;
  notes: string[];
}

/**
 * The layout reader (ADR 0276 §1): the source of a function the runner calls in the layout's own page as
 * `(${PAGE_LAYOUT_SCRIPT})(request)` (CDP `Runtime.evaluate`, `awaitPromise` and `returnByValue`), with the
 * `PageLayoutRequest`, in a page that holds an empty standards-mode document, has no network and is the viewport's
 * size. Plain ES2020 in a string: it runs in the computer's Chrome, never here.
 *
 * - It reads the markup inertly (`DOMParser`), leaves out what a screen can't hold (scripts, frames, media, canvases,
 *   style sheets by address, scripts in attributes), moves the head's `<style>`s in front of the content, writes the
 *   page's `<html>`/`<body>` inline styles as a `<style>` of `!important` rules (they beat every rule as an attribute
 *   did), and gives each picture of `request.pictures` a placeholder of its natural size (an SVG data address; its
 *   address kept aside). That is written as the body's content, so elements are numbered in the body's document
 *   order, and `source` is that content with the pictures' addresses back.
 * - The canvas's text font is the page's default through a head `<style>` in the lowest cascade layer (any rule of
 *   the markup wins over it), never part of the source; the fonts come in as `FontFace`s from their bytes.
 * - Once fonts and pictures are ready (and animations finished), it walks the page in document order and answers what
 *   the browser drew. Text: per element that lays out its own lines, with the browser's line breaks read from each
 *   character's box (`Range` rects), whitespace collapsed as CSS does, `text-overflow: ellipsis` and line clamps as
 *   the visible part and "…". `::before`/`::after` are read by putting an element with their computed style in their
 *   place for a moment. Clipping follows `overflow` (an absolutely placed element escapes the boxes between it and its
 *   containing block), z-index orders pieces only between positioned subtrees.
 */
export const PAGE_LAYOUT_SCRIPT = String.raw`async function (request) {
  "use strict";
  const MAX_NODES = ${PAGE_LAYOUT_LIMITS.nodes};
  const MAX_HEIGHT = ${PAGE_LAYOUT_LIMITS.maxHeight};
  const MAX_SVG = 300000;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const WAS = "data-agentes-was-";
  const doc = document;
  const root = doc.documentElement;
  const body = doc.body;
  const notes = [];
  const said = new Set();
  const note = (text) => {
    if (!said.has(text)) {
      said.add(text);
      notes.push(text);
    }
  };
  const until = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const px = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  };
  const r2 = (n) => Math.round(n * 100) / 100;

  // ── Small text helpers ───────────────────────────────────────────────────
  /** Splits on sep outside parentheses, brackets and quotes. */
  function split(text, sep) {
    const out = [];
    let depth = 0;
    let quote = "";
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quote) {
        if (ch === "\\") i++;
        else if (ch === quote) quote = "";
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth--;
      else if (ch === sep && depth === 0) {
        out.push(text.slice(start, i).trim());
        start = i + 1;
      }
    }
    out.push(text.slice(start).trim());
    return out.filter((s) => s !== "");
  }
  const firstFamily = (list) =>
    (split(String(list || ""), ",")[0] || "").replace(/^["']|["']$/g, "").trim() || "sans-serif";
  const cssString = (s) => '"' + String(s).replace(/[\\"]/g, "\\$&").replace(/[\n\r\f]/g, " ") + '"';

  // ── Colors: "#rrggbb", or "#rrggbbaa" when not opaque ──────────────────────
  let paint = null;
  const colors = new Map();
  const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  const channel = (v) => (String(v).endsWith("%") ? (parseFloat(v) * 255) / 100 : parseFloat(v));
  const unit = (v) => (String(v).endsWith("%") ? parseFloat(v) / 100 : parseFloat(v));
  function viaCanvas(v) {
    if (!paint) {
      const canvas = doc.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      paint = canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!paint) return null;
    paint.fillStyle = "#010203";
    paint.fillStyle = v;
    if (paint.fillStyle === "#010203" && v.toLowerCase() !== "#010203") return null;
    paint.clearRect(0, 0, 1, 1);
    paint.fillRect(0, 0, 1, 1);
    const d = paint.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  }
  function rgba(value) {
    const v = String(value || "").trim();
    if (colors.has(v)) return colors.get(v);
    let out = null;
    let m = /^rgba?\(\s*([-\d.e]+%?)[\s,]+([-\d.e]+%?)[\s,]+([-\d.e]+%?)(?:\s*[,/]\s*([-\d.e]+%?))?\s*\)$/i.exec(v);
    if (m) out = [channel(m[1]), channel(m[2]), channel(m[3]), m[4] === undefined ? 1 : unit(m[4])];
    else if ((m = /^color\(srgb\s+([-\d.e]+%?)\s+([-\d.e]+%?)\s+([-\d.e]+%?)(?:\s*\/\s*([-\d.e]+%?))?\s*\)$/i.exec(v))) {
      out = [unit(m[1]) * 255, unit(m[2]) * 255, unit(m[3]) * 255, m[4] === undefined ? 1 : unit(m[4])];
    } else if (/^transparent$/i.test(v)) out = [0, 0, 0, 0];
    else if (v && v !== "none") out = viaCanvas(v);
    colors.set(v, out);
    return out;
  }
  /** The color as hex; null when it isn't one or is fully transparent (unless clear ones are wanted). */
  function hex(value, clear) {
    const c = rgba(value);
    if (!c || (c[3] <= 0.003 && !clear)) return null;
    return "#" + hex2(c[0]) + hex2(c[1]) + hex2(c[2]) + (c[3] >= 0.997 ? "" : hex2(c[3] * 255));
  }
  function faded(value, alpha) {
    const c = rgba(value);
    return c ? "#" + hex2(c[0]) + hex2(c[1]) + hex2(c[2]) + hex2(c[3] * alpha * 255) : null;
  }

  // ── The page: base font, fonts, markup ───────────────────────────────────
  const base = request.base || {};
  const own = doc.createElement("style");
  own.setAttribute("data-agentes", "");
  own.textContent =
    "@layer agentes-base{:where(html){font-family:" +
    cssString(base.family || "sans-serif") +
    ",sans-serif;color:" +
    (hex(base.color) || "#000000") +
    ";font-size:" +
    (Number.isFinite(base.size) && base.size > 0 ? base.size : 16) +
    "px}}*{content-visibility:visible!important}" +
    "[data-agentes-before]::before,[data-agentes-after]::after{content:none!important}";
  doc.head.appendChild(own);

  const loading = [];
  for (const f of Array.isArray(request.fonts) ? request.fonts : []) {
    try {
      const bin = atob(String(f.data || ""));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const face = new FontFace(String(f.family), bytes.buffer, {
        weight: String(f.weight || "400"),
        style: f.style === "italic" ? "italic" : "normal",
      });
      doc.fonts.add(face);
      loading.push(face.load().catch(() => note("The font " + f.family + " couldn't be read")));
    } catch (e) {
      note("The font " + f.family + " couldn't be read");
    }
  }

  const parsed = new DOMParser().parseFromString(String(request.html || ""), "text/html");
  const pbody = parsed.body;
  const counts = {};
  for (const el of Array.from(
    parsed.querySelectorAll(
      "script, noscript, template, iframe, frame, frameset, object, embed, video, audio, canvas, portal",
    ),
  )) {
    if (!el.isConnected) continue;
    counts[el.localName] = (counts[el.localName] || 0) + 1;
    el.remove();
  }
  let linked = 0;
  for (const el of Array.from(parsed.querySelectorAll("link, meta, base, title"))) {
    if (el.localName === "link" && /(^|\s)stylesheet(\s|$)/i.test(el.getAttribute("rel") || "")) linked++;
    el.remove();
  }
  if (linked) note("Style sheets by address were left out (" + linked + "): a screen has no network");
  pbody.prepend(...Array.from(parsed.head.querySelectorAll("style")));
  const pageRules = [];
  for (const pair of [
    [parsed.documentElement, "html"],
    [pbody, "body"],
  ]) {
    const el = pair[0];
    const decls = [];
    const inline = el.getAttribute("style");
    if (inline) {
      const probe = parsed.createElement("div");
      probe.setAttribute("style", inline);
      for (let i = 0; i < probe.style.length; i++) {
        const p = probe.style[i];
        decls.push(p + ":" + probe.style.getPropertyValue(p) + "!important");
      }
    }
    const dir = (el.getAttribute("dir") || "").toLowerCase();
    if (dir === "rtl" || dir === "ltr") decls.push("direction:" + dir);
    if (decls.length) pageRules.push(pair[1] + "{" + decls.join(";") + "}");
    for (const a of Array.from(el.attributes)) {
      if (a.name !== "style" && a.name !== "dir" && a.name !== "lang") {
        note("The <" + pair[1] + "> element's " + a.name + " was left out: style " + pair[1] + " itself");
      }
    }
  }
  if (pageRules.length) {
    const s = parsed.createElement("style");
    s.textContent = pageRules.join("").replace(/<\//g, "<\\/");
    pbody.prepend(s);
  }
  let handlers = 0;
  for (const el of Array.from(pbody.querySelectorAll("*"))) {
    for (const a of Array.from(el.attributes)) {
      const name = a.name.toLowerCase();
      if (
        name.startsWith("on") ||
        (/^(href|src|action|formaction|xlink:href|data)$/.test(name) && /^\s*javascript:/i.test(a.value))
      ) {
        el.removeAttribute(a.name);
        handlers++;
      }
    }
  }
  if (handlers) note("Scripts in attributes were left out (" + handlers + ")");

  // Pictures brought in: a placeholder of their natural size, their address kept aside for the source.
  const pictures = request.pictures && typeof request.pictures === "object" ? request.pictures : {};
  const stash = (el, name, value) => {
    el.setAttribute(WAS + name, el.hasAttribute(name) ? "=" + el.getAttribute(name) : "");
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  };
  let offline = 0;
  for (const img of Array.from(pbody.querySelectorAll("img"))) {
    const src = img.getAttribute("src");
    const size = src !== null && Object.prototype.hasOwnProperty.call(pictures, src) ? pictures[src] : null;
    if (!size) {
      if (src && !/^\s*data:/i.test(src)) offline++;
      continue;
    }
    const w = Math.max(1, Math.round(Number(size.w) || 1));
    const h = Math.max(1, Math.round(Number(size.h) || 1));
    const svg = '<svg xmlns="' + SVG_NS + '" width="' + w + '" height="' + h + '"/>';
    stash(img, "src", "data:image/svg+xml," + encodeURIComponent(svg));
    for (const a of ["srcset", "sizes", "loading"]) if (img.hasAttribute(a)) stash(img, a, null);
    const pic = img.parentElement && img.parentElement.localName === "picture" ? img.parentElement : null;
    if (pic) for (const s of Array.from(pic.querySelectorAll("source"))) if (s.hasAttribute("srcset")) stash(s, "srcset", null);
  }
  if (offline) note(offline + " picture(s) weren't brought in: each is only its box");

  body.innerHTML = pbody.innerHTML;
  const copy = doc.implementation.createHTMLDocument("").importNode(body, true);
  for (const el of Array.from(copy.querySelectorAll("*"))) {
    for (const a of Array.from(el.attributes)) {
      if (!a.name.startsWith(WAS)) continue;
      const name = a.name.slice(WAS.length);
      el.removeAttribute(a.name);
      if (a.value === "") el.removeAttribute(name);
      else el.setAttribute(name, a.value.slice(1));
    }
  }
  const source = copy.innerHTML;
  const all = Array.from(body.querySelectorAll("*"));
  const index = new Map();
  all.forEach((el, i) => index.set(el, i));
  const elements = all.map((el) => {
    const parent = el.parentElement;
    const name = el.getAttribute("id") || el.getAttribute("data-name");
    const item = { parent: parent && parent !== body ? index.get(parent) : -1, tag: el.localName };
    if (name) item.name = name.slice(0, 200);
    return item;
  });

  scrollTo(0, 0);
  await Promise.race([Promise.all(loading), until(5000)]);
  const pending = Array.from(doc.images)
    .filter((img) => !img.complete)
    .map(
      (img) =>
        new Promise((resolve) => {
          img.addEventListener("load", resolve, { once: true });
          img.addEventListener("error", resolve, { once: true });
        }),
    );
  await Promise.race([Promise.all(pending), until(4000)]);
  await Promise.race([doc.fonts.ready, until(4000)]);
  for (const a of doc.getAnimations()) {
    try {
      a.finish();
    } catch (e) {
      try {
        a.cancel();
      } catch (e2) {}
    }
  }

  // ── Geometry ──────────────────────────────────────────────────────────────
  const styles = new Map();
  const style = (el) => {
    let cs = styles.get(el);
    if (!cs) {
      cs = getComputedStyle(el);
      styles.set(el, cs);
    }
    return cs;
  };
  const width = Math.round(innerWidth);
  const tall = Math.ceil(Math.max(root.scrollHeight, body.scrollHeight, Number(request.height) || 0));
  const height = Math.min(tall, MAX_HEIGHT);
  if (tall > MAX_HEIGHT) note("The page is " + tall + " px tall: what lies below " + MAX_HEIGHT + " px was left out");
  const page = { x: 0, y: 0, w: width, h: height };
  const rectOf = (r) => ({ x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height });
  const tidy = (b) => ({ x: r2(b.x), y: r2(b.y), w: r2(b.w), h: r2(b.h) });
  function meet(a, b) {
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    const right = Math.min(a.x + a.w, b.x + b.w);
    const bottom = Math.min(a.y + a.h, b.y + b.h);
    return right > x && bottom > y ? { x, y, w: right - x, h: bottom - y } : null;
  }
  const near = (a, b) =>
    Math.abs(a.x - b.x) < 1.5 && Math.abs(a.y - b.y) < 1.5 && Math.abs(a.w - b.w) < 1.5 && Math.abs(a.h - b.h) < 1.5;
  function clipLine(line, clip) {
    if (!clip) return line;
    if (line.h === 0) {
      if (line.y < clip.y || line.y > clip.y + clip.h) return null;
      const x = Math.max(line.x, clip.x);
      const right = Math.min(line.x + line.w, clip.x + clip.w);
      return right > x ? { x, y: line.y, w: right - x, h: 0 } : null;
    }
    if (line.x < clip.x || line.x > clip.x + clip.w) return null;
    const y = Math.max(line.y, clip.y);
    const bottom = Math.min(line.y + line.h, clip.y + clip.h);
    return bottom > y ? { x: line.x, y, w: 0, h: bottom - y } : null;
  }
  const inset = (cs, b, padding) => {
    const l = px(cs.borderLeftWidth) + (padding ? px(cs.paddingLeft) : 0);
    const t = px(cs.borderTopWidth) + (padding ? px(cs.paddingTop) : 0);
    const r = px(cs.borderRightWidth) + (padding ? px(cs.paddingRight) : 0);
    const bt = px(cs.borderBottomWidth) + (padding ? px(cs.paddingBottom) : 0);
    return { x: b.x + l, y: b.y + t, w: Math.max(0, b.w - l - r), h: Math.max(0, b.h - t - bt) };
  };
  let meter = null;
  function measure(text, cs) {
    if (!meter) meter = doc.createElement("canvas").getContext("2d");
    if (!meter) return 0;
    meter.font = [cs.fontStyle, cs.fontWeight, cs.fontSize, cs.fontFamily].join(" ");
    return meter.measureText(text).width;
  }

  // ── Looks ────────────────────────────────────────────────────────────────
  const SIDES = ["Top", "Right", "Bottom", "Left"];
  const lineStyle = (s) => (s === "dashed" ? "dashed" : s === "dotted" ? "dotted" : "solid");
  function radiusOf(cs, b) {
    let max = 0;
    for (const corner of ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"]) {
      const first = String(cs[corner] || "0").split(/\s+/)[0];
      max = Math.max(max, first.endsWith("%") ? (parseFloat(first) / 100) * Math.min(b.w, b.h) : px(first));
    }
    return Math.min(max, Math.min(b.w, b.h) / 2);
  }
  const DIRECTIONS = {
    "to top": 0,
    "to right": 90,
    "to bottom": 180,
    "to left": 270,
    "to top right": 45,
    "to right top": 45,
    "to bottom right": 135,
    "to right bottom": 135,
    "to bottom left": 225,
    "to left bottom": 225,
    "to top left": 315,
    "to left top": 315,
  };
  const stopColor = (stop) => stop.replace(/(\s+-?[\d.]+(%|[a-z]+)?)+$/i, "");
  /** The first background layer: a linear gradient's ends and angle, or another gradient's first color. */
  function backgroundOf(image) {
    const layer = split(String(image || ""), ",")[0] || "";
    const open = layer.indexOf("(");
    const kind = open > 0 ? layer.slice(0, open).toLowerCase() : "";
    if (/^url\(/i.test(layer) || /image-set\(/i.test(layer)) {
      note("Background pictures by address weren't drawn");
      return null;
    }
    if (!/gradient$/.test(kind)) return null;
    const args = split(layer.slice(open + 1, layer.lastIndexOf(")")), ",");
    let angle = 180;
    const first = (args[0] || "").replace(/\s*\bin\s+[a-z-]+(\s+(shorter|longer|increasing|decreasing)\s+hue)?/i, "").trim();
    const turn = /^(-?[\d.]+)(deg|grad|rad|turn)$/.exec(first);
    let stops = args;
    if (turn) {
      const n = parseFloat(turn[1]);
      angle = turn[2] === "deg" ? n : turn[2] === "grad" ? n * 0.9 : turn[2] === "rad" ? (n * 180) / Math.PI : n * 360;
      stops = args.slice(1);
    } else if (/^to\s/.test(first)) {
      angle = DIRECTIONS[first.replace(/\s+/g, " ")];
      if (angle === undefined) angle = 180;
      stops = args.slice(1);
    } else if (!first || /^(circle|ellipse|from|at|closest|farthest)\b/.test(first) || /^[\d.]+(px|%)/.test(first)) {
      stops = args.slice(1);
    }
    const found = stops.map(stopColor).filter((c) => rgba(c));
    if (found.length === 0) return null;
    if (!/^(repeating-)?linear-gradient$/.test(kind) || found.length === 1) {
      note("Radial and conic gradients are drawn with their first color");
      return { fill: hex(found[0]) };
    }
    return {
      gradient: { from: hex(found[0], true), to: hex(found[found.length - 1], true), angle: r2(((angle % 360) + 360) % 360) },
    };
  }
  function shadowOf(value) {
    if (!value || value === "none") return null;
    for (const layer of split(value, ",")) {
      if (/\binset\b/.test(layer)) continue;
      const found = /([a-z-]+\([^)]*\)|#[0-9a-f]{3,8}\b)/i.exec(layer);
      const color = found ? hex(found[0]) : "#000000";
      if (!color) continue;
      const nums = (found ? layer.replace(found[0], " ") : layer).match(/-?[\d.]+/g) || [];
      return { x: r2(px(nums[0])), y: r2(px(nums[1])), blur: r2(px(nums[2])), color };
    }
    return null;
  }
  const bordersOf = (cs) =>
    SIDES.map((s) => {
      const st = cs["border" + s + "Style"];
      const w = st === "none" || st === "hidden" ? 0 : px(cs["border" + s + "Width"]);
      return { w, color: w > 0 ? hex(cs["border" + s + "Color"]) : null, style: lineStyle(st) };
    });

  // ── Pieces ───────────────────────────────────────────────────────────────
  const nodes = [];
  const layers = [];
  let full = false;
  function add(node, z, op) {
    if (nodes.length >= MAX_NODES) {
      full = true;
      return;
    }
    if (op < 0.999) node.opacity = r2(op);
    nodes.push(node);
    layers.push(z);
  }
  function emitBox(el, cs, b, clip, op, z, idx) {
    if (b.w <= 0 || b.h <= 0 || !clip) return;
    const sides = bordersOf(cs);
    let fill = hex(cs.backgroundColor);
    let gradient = null;
    if (cs.backgroundImage && cs.backgroundImage !== "none" && cs.backgroundClip !== "text") {
      const bg = backgroundOf(cs.backgroundImage);
      if (bg && bg.gradient) gradient = bg.gradient;
      else if (bg && bg.fill && !fill) fill = bg.fill;
    }
    const s0 = sides[0];
    const same = sides.every((s) => s.w > 0 && s.color && s.w === s0.w && s.color === s0.color && s.style === s0.style);
    const shadow = shadowOf(cs.boxShadow);
    if (fill || gradient || same || shadow) {
      const cut = meet(b, clip);
      if (cut) {
        const node = { kind: "box", el: idx, box: tidy(cut) };
        if (fill) node.fill = fill;
        if (gradient) node.gradient = gradient;
        if (same) node.border = { width: r2(s0.w), color: s0.color, style: s0.style };
        const radius = radiusOf(cs, b);
        if (radius > 0) node.radius = r2(radius);
        if (shadow) node.shadow = shadow;
        add(node, z, op);
      }
    }
    if (same) return;
    sides.forEach((s, i) => {
      if (!(s.w > 0 && s.color)) return;
      const half = s.w / 2;
      const line =
        i === 0
          ? { x: b.x, y: b.y + half, w: b.w, h: 0 }
          : i === 1
            ? { x: b.x + b.w - half, y: b.y, w: 0, h: b.h }
            : i === 2
              ? { x: b.x, y: b.y + b.h - half, w: b.w, h: 0 }
              : { x: b.x + half, y: b.y, w: 0, h: b.h };
      const cut = clipLine(line, clip);
      if (cut) add({ kind: "line", el: idx, box: tidy(cut), color: s.color, width: r2(s.w), style: s.style }, z, op);
    });
  }
  function emitHr(el, cs, b, clip, op, z, idx) {
    if (hex(cs.backgroundColor) || (cs.backgroundImage && cs.backgroundImage !== "none")) {
      emitBox(el, cs, b, clip, op, z, idx);
      return;
    }
    const side = bordersOf(cs).find((s) => s.w > 0 && s.color);
    if (!side || !clip || b.w <= 0) return;
    const cut = clipLine({ x: b.x, y: b.y + b.h / 2, w: b.w, h: 0 }, clip);
    if (cut) add({ kind: "line", el: idx, box: tidy(cut), color: side.color, width: r2(Math.max(1, b.h)), style: side.style }, z, op);
  }
  function emitImage(el, cs, b, clip, op, z, idx, round) {
    const was = el.getAttribute(WAS + "src");
    const src = was ? was.slice(1) : el.getAttribute("src") || "";
    if (!src || !clip) return;
    const inner = inset(cs, b, true);
    const cut = inner.w > 0 && inner.h > 0 ? meet(inner, clip) : null;
    if (!cut) return;
    let fit = cs.objectFit === "cover" ? "cover" : cs.objectFit === "fill" ? "fill" : "contain";
    if (cut.w < inner.w - 0.5 || cut.h < inner.h - 0.5) fit = "cover";
    const node = { kind: "image", el: idx, box: tidy(cut), src, fit };
    let radius = radiusOf(cs, b);
    if (round && near(round.rect, cut)) radius = Math.max(radius, round.radius);
    if (radius > 0) node.radius = r2(radius);
    const alt = el.getAttribute("alt");
    if (alt) node.alt = alt.slice(0, 500);
    add(node, z, op);
  }
  const SVG_PAINT = {
    fill: "rgb(0, 0, 0)",
    "fill-opacity": "1",
    "fill-rule": "nonzero",
    stroke: "none",
    "stroke-width": "1px",
    "stroke-opacity": "1",
    "stroke-linecap": "butt",
    "stroke-linejoin": "miter",
    "stroke-dasharray": "none",
    "stroke-dashoffset": "0px",
    "stroke-miterlimit": "4",
  };
  const SVG_FONT = ["font-family", "font-size", "font-weight", "font-style", "text-anchor", "letter-spacing"];
  const SVG_SHAPES = new Set([
    "svg", "g", "path", "circle", "ellipse", "line", "polyline", "polygon", "rect", "text", "tspan", "textPath", "use", "symbol",
  ]);
  /** An inline SVG on its own: its computed paint written on each shape, currentColor resolved, its size. */
  function svgOf(svg, cs, b) {
    const color = hex(cs.color) || "#000000";
    const clone = svg.cloneNode(true);
    const from = [svg].concat(Array.from(svg.querySelectorAll("*")));
    const to = [clone].concat(Array.from(clone.querySelectorAll("*")));
    const inline = from.length <= 2000;
    if (!inline) note("Large SVGs keep their own styles only");
    for (let i = 0; inline && i < from.length && i < to.length; i++) {
      const s = from[i];
      const d = to[i];
      const tag = s.localName;
      const scs = getComputedStyle(s);
      const decl = [];
      if (tag === "stop") decl.push("stop-color:" + scs.stopColor, "stop-opacity:" + scs.stopOpacity);
      else if (SVG_SHAPES.has(tag)) {
        for (const p of Object.keys(SVG_PAINT)) {
          const v = scs.getPropertyValue(p);
          if (v && (v !== SVG_PAINT[p] || s.hasAttribute(p) || (s.getAttribute("style") || "").includes(p))) {
            decl.push(p + ":" + v);
          }
        }
        if (tag === "text" || tag === "tspan" || tag === "textPath") for (const p of SVG_FONT) decl.push(p + ":" + scs.getPropertyValue(p));
      }
      if (i > 0 && scs.display === "none") decl.push("display:none");
      if (scs.visibility && scs.visibility !== "visible") decl.push("visibility:" + scs.visibility);
      if (i > 0 && scs.opacity !== "1" && scs.opacity !== "") decl.push("opacity:" + scs.opacity);
      if (i === 0) d.removeAttribute("style");
      if (decl.length) {
        const mine = i === 0 ? "" : d.getAttribute("style");
        d.setAttribute("style", (mine ? mine + ";" : "") + decl.join(";"));
      }
    }
    for (const x of Array.from(clone.querySelectorAll("style, script, foreignObject"))) x.remove();
    const outside = [];
    for (const u of Array.from(clone.querySelectorAll("use"))) {
      const ref = u.getAttribute("href") || u.getAttribute("xlink:href") || "";
      if (!ref.startsWith("#")) {
        if (ref) note("SVG icons from a file by address weren't drawn");
        continue;
      }
      const target = doc.getElementById(ref.slice(1));
      if (target && !svg.contains(target) && !outside.includes(target)) outside.push(target);
    }
    if (outside.length) {
      const defs = doc.createElementNS(SVG_NS, "defs");
      for (const t of outside) defs.appendChild(t.cloneNode(true));
      clone.insertBefore(defs, clone.firstChild);
    }
    clone.setAttribute("xmlns", SVG_NS);
    clone.setAttribute("width", String(r2(b.w)));
    clone.setAttribute("height", String(r2(b.h)));
    let markup = clone.outerHTML;
    if (/\sxlink:/.test(markup) && !/xmlns:xlink=/.test(markup)) {
      markup = markup.replace(/^<svg/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
    }
    markup = markup.replace(/currentColor/gi, color);
    if (markup.length > MAX_SVG) {
      note("An SVG longer than " + MAX_SVG + " characters was left out");
      return null;
    }
    return markup;
  }
  const TEXT_FIELDS = new Set([
    "", "text", "search", "email", "url", "tel", "password", "number", "date", "time", "datetime-local", "month", "week",
  ]);
  const alignOf = (cs) => {
    const a = cs.textAlign;
    const rtl = cs.direction === "rtl";
    if (a === "center" || a === "-webkit-center") return "center";
    if (a === "right" || a === "-webkit-right" || (a === "end" && !rtl) || (a === "start" && rtl)) return "right";
    return "left";
  };
  const lineHeightOf = (cs, fallback) => (cs.lineHeight && cs.lineHeight !== "normal" ? px(cs.lineHeight) : fallback);
  /** A form field's box is drawn as any box; this is its value (or placeholder) as text, and a native check's look. */
  function emitField(el, cs, b, clip, op, z, idx) {
    const tag = el.localName;
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (tag === "input" && (type === "checkbox" || type === "radio")) {
      if (cs.appearance === "none") return;
      const radio = type === "radio";
      const accent = hex(cs.accentColor) || "#0075ff";
      const on = el.checked;
      const cut = meet(b, clip);
      if (!cut) return;
      add(
        {
          kind: "box",
          el: idx,
          box: tidy(cut),
          fill: on && !radio ? accent : "#ffffff",
          border: { width: on && radio ? r2(Math.max(3, b.w * 0.3)) : 1, color: on ? accent : "#767676", style: "solid" },
          radius: radio ? r2(b.w / 2) : 2,
        },
        z,
        op,
      );
      if (on && !radio) {
        add(
          {
            kind: "svg",
            el: idx,
            box: tidy(cut),
            svg:
              '<svg xmlns="' + SVG_NS + '" viewBox="0 0 16 16" width="' + r2(b.w) + '" height="' + r2(b.h) +
              '"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="#ffffff" stroke-width="2"/></svg>',
          },
          z,
          op,
        );
      }
      return;
    }
    let text = "";
    let hint = false;
    if (tag === "input") {
      if (type === "submit" || type === "reset" || type === "button") {
        text = el.value || (type === "submit" ? "Submit" : type === "reset" ? "Reset" : "");
      } else if (TEXT_FIELDS.has(type)) text = type === "password" ? "\u2022".repeat(el.value.length) : el.value;
      else return;
    } else if (tag === "textarea") text = el.value;
    else if (tag === "select") {
      const o = (el.selectedOptions && el.selectedOptions[0]) || el.options[0];
      text = o ? o.text : "";
    }
    if (!text && (tag === "input" || tag === "textarea") && el.placeholder) {
      text = el.placeholder;
      hint = true;
    }
    if (!text) return;
    const inner = inset(cs, b, true);
    const size = px(cs.fontSize) || 13;
    const lh = lineHeightOf(cs, size * 1.2);
    let lines = tag === "textarea" ? text.split("\n") : [text.replace(/\n/g, " ")];
    if (tag !== "textarea") {
      let fit = lines[0];
      while (fit.length > 1 && measure(fit, cs) > inner.w + 0.5) fit = fit.slice(0, -1);
      lines = [fit];
    }
    const y = tag === "textarea" ? inner.y : inner.y + (inner.h - lh) / 2;
    const box = { x: inner.x, y, w: inner.w, h: lh * lines.length };
    const cut = meet(box, clip);
    if (!cut || cut.y > box.y + 0.5) return;
    let color = hex(cs.color) || "#000000";
    if (hint) color = hex(getComputedStyle(el, "::placeholder").color) || faded(cs.color, 0.5) || color;
    const node = {
      kind: "text",
      el: idx,
      box: tidy(box),
      runs: [{ text: lines.join("\n") }],
      family: firstFamily(cs.fontFamily),
      size: r2(size),
      weight: parseInt(cs.fontWeight, 10) || 400,
      color,
      align: alignOf(cs),
      lineHeight: r2(lh),
      lines: lines.length,
    };
    if (cs.fontStyle !== "normal") node.italic = true;
    if (cs.letterSpacing !== "normal" && px(cs.letterSpacing)) node.tracking = r2(px(cs.letterSpacing));
    if (cs.textTransform === "uppercase") node.caps = true;
    add(node, z, op);
  }

  // ── ::before, ::after and list markers ─────────────────────────────────
  /** The text a computed content value draws; null when it draws a picture. */
  function contentText(value, el) {
    const s = String(value);
    let out = "";
    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        while (j < s.length && s[j] !== ch) {
          if (s[j] === "\\") {
            const code = /^[0-9a-fA-F]{1,6} ?/.exec(s.slice(j + 1, j + 8));
            if (code) {
              out += String.fromCodePoint(parseInt(code[0], 16) || 0xfffd);
              j += 1 + code[0].length;
            } else {
              out += s[j + 1] || "";
              j += 2;
            }
            continue;
          }
          out += s[j];
          j++;
        }
        i = j + 1;
        continue;
      }
      if (ch === "/") break;
      const word = /^[a-z-]+/i.exec(s.slice(i));
      if (!word) {
        i++;
        continue;
      }
      const name = word[0].toLowerCase();
      if (s[i + name.length] === "(") {
        let depth = 0;
        let j = i + name.length;
        for (; j < s.length; j++) {
          if (s[j] === "(") depth++;
          else if (s[j] === ")" && --depth === 0) break;
        }
        const arg = s.slice(i + name.length + 1, j).trim();
        if (name === "attr") out += el.getAttribute(arg.split(/[\s,]+/)[0]) || "";
        else if (name !== "counter" && name !== "counters") return null;
        i = j + 1;
        continue;
      }
      if (name === "open-quote") out += "\u201c";
      else if (name === "close-quote") out += "\u201d";
      i += name.length;
    }
    return out;
  }
  const NO_COPY = /^(content|animation|transition|counter-|quotes$|will-change|view-transition|-webkit-locale)/;
  const pseudoEls = new Set();
  /** Draws el's ::before or ::after: an element with its computed style stands in its place while it is read. */
  function pseudo(el, which, st) {
    const pcs = getComputedStyle(el, which);
    const content = pcs.content;
    if (!content || content === "none" || content === "normal" || pcs.display === "none") return;
    const text = contentText(content, el);
    if (text === null) {
      note("Pictures drawn by ::before or ::after weren't drawn");
      return;
    }
    const span = doc.createElement("span");
    for (let i = 0; i < pcs.length; i++) {
      const p = pcs[i];
      if (!NO_COPY.test(p)) span.style.setProperty(p, pcs.getPropertyValue(p));
    }
    span.textContent = text;
    span.setAttribute("data-agentes-before", "");
    span.setAttribute("data-agentes-after", "");
    const mark = which === "::before" ? "data-agentes-before" : "data-agentes-after";
    el.setAttribute(mark, "");
    if (which === "::before") el.insertBefore(span, el.firstChild);
    else el.appendChild(span);
    pseudoEls.add(span);
    try {
      visit(span, st);
    } finally {
      span.remove();
      el.removeAttribute(mark);
      styles.delete(span);
    }
  }
  const BULLETS = { disc: "\u2022", circle: "\u25e6", square: "\u25aa", "disclosure-closed": "\u25b8", "disclosure-open": "\u25be" };
  const roman = (n) => {
    const table = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
    let out = "";
    for (const pair of table) while (n >= pair[0]) {
      out += pair[1];
      n -= pair[0];
    }
    return out;
  };
  const letters = (n) => {
    let out = "";
    for (; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    return out;
  };
  function markerText(el, cs) {
    const m = getComputedStyle(el, "::marker").content;
    if (m && m !== "normal" && m !== "none") return contentText(m, el);
    const type = cs.listStyleType;
    if (!type || type === "none") return null;
    if (/^["']/.test(type)) return contentText(type, el);
    if (BULLETS[type]) return BULLETS[type];
    const list = el.parentElement;
    let n = list && list.localName === "ol" && list.hasAttribute("start") ? parseInt(list.getAttribute("start"), 10) || 1 : 1;
    for (let s = el.previousElementSibling; s; s = s.previousElementSibling) if (style(s).display === "list-item") n++;
    if (el.hasAttribute("value")) n = parseInt(el.getAttribute("value"), 10) || n;
    const ord = /alpha|latin/.test(type) ? letters(n) : /roman/.test(type) ? roman(n) : String(n);
    return (/^lower-/.test(type) ? ord.toLowerCase() : ord) + ".";
  }
  function firstGlyph(el) {
    const walk = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const at = t.data.search(/\S/);
      if (at < 0) continue;
      range.setStart(t, at);
      range.setEnd(t, at + 1);
      const r = range.getClientRects()[0];
      if (r && r.height > 0) return r;
    }
    return null;
  }
  function emitMarker(el, cs, b, clip, op, z, idx) {
    const text = markerText(el, cs);
    if (!text || !clip) return;
    const mcs = getComputedStyle(el, "::marker");
    const size = px(mcs.fontSize) || px(cs.fontSize) || 16;
    const lh = lineHeightOf(cs, size * 1.2);
    const w = measure(text + " ", mcs);
    const inner = inset(cs, b, true);
    const glyph = firstGlyph(el);
    const y = glyph ? glyph.top - (lh - glyph.height) / 2 : inner.y;
    const x = cs.listStylePosition === "inside" ? inner.x : inner.x - w;
    const box = { x, y, w, h: lh };
    if (!meet(box, clip)) return;
    const node = {
      kind: "text",
      el: idx,
      box: tidy(box),
      runs: [{ text }],
      family: firstFamily(mcs.fontFamily),
      size: r2(size),
      weight: parseInt(mcs.fontWeight, 10) || 400,
      color: hex(mcs.color) || hex(cs.color) || "#000000",
      align: "left",
      lineHeight: r2(lh),
      lines: 1,
    };
    add(node, z, op);
  }

  // ── Text ─────────────────────────────────────────────────────────────────
  const range = doc.createRange();
  const INLINE = new Set([
    "inline", "contents", "none", "ruby", "ruby-text", "ruby-base", "table-row", "table-row-group",
    "table-header-group", "table-footer-group", "table-column", "table-column-group",
  ]);
  const REPLACED = new Set([
    "img", "svg", "input", "textarea", "select", "video", "audio", "canvas", "iframe", "object", "embed", "hr", "br",
    "wbr", "meter", "progress", "math", "option", "optgroup",
  ]);
  const ownsLines = (el, cs) => pseudoEls.has(el) || (!INLINE.has(cs.display) && !REPLACED.has(el.localName));
  const collapseOf = (cs) => {
    const c = cs.whiteSpaceCollapse;
    if (c) return c === "collapse" ? "collapse" : c === "preserve-breaks" ? "breaks" : "preserve";
    const w = cs.whiteSpace;
    return w === "pre" || w === "pre-wrap" || w === "break-spaces" ? "preserve" : w === "pre-line" ? "breaks" : "collapse";
  };
  const linkOf = (a) => {
    const h = (a.getAttribute("href") || "").trim();
    return /^(https?:|mailto:)/i.test(h) ? h.slice(0, 2048) : null;
  };
  /** Boxes already drawn under their block's text (inline elements with a look), and inline ones read as highlight. */
  const boxed = new Set();
  const spread = new Set();
  function marksOf(el, cs, up) {
    const deco = cs.textDecorationLine || "";
    let color = hex(cs.color);
    if (!color && (cs.backgroundClip === "text" || cs.webkitBackgroundClip === "text")) {
      const bg = backgroundOf(cs.backgroundImage);
      color = bg ? (bg.gradient ? bg.gradient.from : bg.fill) : hex(cs.backgroundColor);
    }
    return {
      family: firstFamily(cs.fontFamily),
      size: r2(px(cs.fontSize)),
      weight: parseInt(cs.fontWeight, 10) || 400,
      italic: cs.fontStyle !== "normal",
      color,
      tracking: cs.letterSpacing === "normal" ? 0 : r2(px(cs.letterSpacing)),
      caps: cs.textTransform === "uppercase",
      transform: cs.textTransform,
      underline: up.under || deco.includes("underline"),
      strike: up.strike || deco.includes("line-through"),
      link: (el.localName === "a" && linkOf(el)) || up.link || null,
      highlight: up.highlight || null,
      ws: collapseOf(cs),
      hidden: cs.visibility !== "visible" || !color,
    };
  }
  /** The text of a block's inline content, in order: text nodes with their marks, and forced breaks. */
  function collect(node, m, segs, inlines) {
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) {
        if (c.data) segs.push({ t: c, m });
        continue;
      }
      if (c.nodeType !== 1 || pseudoEls.has(c)) continue;
      const ccs = style(c);
      if (ccs.display === "none") continue;
      if (c.localName === "br") {
        segs.push({ br: true });
        continue;
      }
      if (ownsLines(c, ccs) || REPLACED.has(c.localName) || c.namespaceURI === SVG_NS) continue;
      const cm = marksOf(c, ccs, { under: m.underline, strike: m.strike, link: m.link, highlight: m.highlight });
      if (ccs.display !== "contents") {
        const bg = hex(ccs.backgroundColor);
        if (bg && c.getClientRects().length > 1) {
          cm.highlight = bg;
          spread.add(c);
        } else inlines.push(c);
      }
      collect(c, cm, segs, inlines);
    }
  }
  const SPACE = /[ \t\n\r\f]/;
  function cased(s, m) {
    if (m.transform === "lowercase") return s.toLowerCase();
    if (m.transform === "capitalize") return s.replace(/(^|\s)(\S)/g, (all, a, b) => a + b.toUpperCase());
    return s;
  }
  /** Each character with its box (one box for a text node on one line that needs no cutting). */
  function glyphsOf(seg, out, slow, clipRight) {
    const t = seg.t;
    const data = t.data;
    if (!slow) {
      range.selectNodeContents(t);
      const solid = Array.from(range.getClientRects()).filter((r) => r.width > 0);
      if (solid.length === 0) {
        if (!/\S/.test(data)) out.push({ s: data, m: seg.m, r: null });
        else if (seg.m.hidden) return;
      } else if (solid.length === 1 && solid[0].right <= clipRight + 0.5) {
        out.push({ s: data, m: seg.m, r: solid[0] });
        return;
      }
      if (solid.length === 0) return;
    }
    for (let i = 0; i < data.length; ) {
      const cp = data.codePointAt(i);
      const len = cp > 0xffff ? 2 : 1;
      range.setStart(t, i);
      range.setEnd(t, i + len);
      const rs = range.getClientRects();
      out.push({ s: data.slice(i, i + len), m: seg.m, r: rs.length ? rs[0] : null });
      i += len;
    }
  }
  /** The block's lines as the browser broke them: a new line wherever a character sits a line lower. */
  function linesOf(items) {
    const lines = [];
    let cur = null;
    const start = (r, forced) => {
      cur = { g: [], top: r ? r.top : NaN, bottom: r ? r.bottom : NaN, base: r ? r.bottom : NaN, h: r ? r.height : NaN, forced };
      lines.push(cur);
    };
    const place = (r) => {
      if (!cur) return start(r, false);
      if (Number.isNaN(cur.base)) {
        cur.top = r.top;
        cur.bottom = r.bottom;
        cur.base = r.bottom;
        cur.h = r.height;
        return;
      }
      if (r.bottom - cur.base > 0.5 * Math.min(r.height || cur.h, cur.h || r.height)) start(r, false);
      else {
        cur.top = Math.min(cur.top, r.top);
        cur.bottom = Math.max(cur.bottom, r.bottom);
      }
    };
    for (const it of items) {
      if (it.br) {
        if (!cur) start(null, true);
        start(null, true);
        continue;
      }
      if (it.m.hidden) continue;
      const text = cased(it.s, it.m);
      for (const ch of text) {
        if (SPACE.test(ch)) {
          if (it.m.ws !== "collapse" && ch === "\n") {
            if (!cur) start(null, true);
            start(null, true);
            continue;
          }
          if (ch === "\r") continue;
          if (it.m.ws === "preserve") {
            if (!cur) start(null, false);
            cur.g.push({ s: ch === "\t" ? "\t" : " ", m: it.m, l: NaN, r: NaN });
            continue;
          }
          if (!cur || cur.g.length === 0 || cur.g[cur.g.length - 1].s === " ") continue;
          cur.g.push({ s: " ", m: it.m, l: NaN, r: NaN, soft: true });
          continue;
        }
        if (it.r) place(it.r);
        else if (!cur) start(null, false);
        cur.g.push({ s: ch, m: it.m, l: it.r ? it.r.left : NaN, r: it.r ? it.r.right : NaN });
      }
    }
    for (const ln of lines) {
      while (ln.g.length && ln.g[0].soft) ln.g.shift();
      while (ln.g.length && ln.g[ln.g.length - 1].soft) ln.g.pop();
    }
    const last = lines[lines.length - 1];
    if (last && last.forced && last.g.length === 0 && lines.length > 1) lines.pop();
    return lines;
  }
  const extent = (ln) => {
    let l = Infinity;
    let r = -Infinity;
    for (const g of ln.g) {
      if (!Number.isNaN(g.l)) l = Math.min(l, g.l);
      if (!Number.isNaN(g.r)) r = Math.max(r, g.r);
    }
    return { l, r };
  };
  /** The visible part of a cut line and "…", as the browser draws it. */
  function ellipsize(ln, limit, ell, keepFitting) {
    let k = 0;
    if (keepFitting) {
      while (k < ln.g.length && (Number.isNaN(ln.g[k].r) || ln.g[k].r <= limit - ell + 0.5)) k++;
      ln.g.length = k;
    } else {
      while (ln.g.length && (Number.isNaN(ln.g[ln.g.length - 1].r) || ln.g[ln.g.length - 1].r + ell > limit + 0.5)) {
        ln.g.pop();
      }
    }
    const lastG = ln.g[ln.g.length - 1];
    const after = lastG && !Number.isNaN(lastG.r) ? lastG.r : extent(ln).l;
    const m = lastG ? lastG.m : null;
    if (m) ln.g.push({ s: "\u2026", m, l: after, r: after + ell });
  }
  const MARK_KEYS = ["family", "size", "weight", "italic", "color", "tracking", "caps"];
  const runKey = (m) =>
    [m.family, m.size, m.weight, m.italic, m.color, m.tracking, m.caps, m.underline, m.strike, m.link, m.highlight].join("|");
  function emitText(el, cs, idx, st, op, z, b) {
    const clip = st.clips.reduce((c, k) => (c ? meet(c, k.rect) : null), page);
    const segs = [];
    const inlines = [];
    const m0 = marksOf(el, cs, { under: st.under, strike: st.strike, link: st.link, highlight: null });
    collect(el, m0, segs, inlines);
    for (const c of inlines) {
      if (boxed.has(c)) continue;
      boxed.add(c);
      const ccs = style(c);
      if (ccs.visibility === "visible" && clip) emitBox(c, ccs, rectOf(c.getBoundingClientRect()), clip, op, z, index.has(c) ? index.get(c) : idx);
    }
    if (!clip || !segs.some((s) => s.br || (s.t && /\S/.test(s.t.data)))) return;
    const tov = cs.textOverflow === "ellipsis" && cs.overflowX !== "visible";
    const clampN = parseInt(cs.webkitLineClamp || cs.lineClamp || "", 10);
    const clamp = Number.isFinite(clampN) && clampN > 0 ? clampN : 0;
    const items = [];
    for (const seg of segs) {
      if (seg.br) items.push(seg);
      else glyphsOf(seg, items, tov || clamp > 0, clip.x + clip.w);
    }
    let lines = linesOf(items);
    const limit = b.x + b.w - px(cs.borderRightWidth) - px(cs.paddingRight);
    const ell = tov || clamp ? measure("\u2026", cs) : 0;
    if (clamp && lines.length > clamp) {
      lines = lines.slice(0, clamp);
      ellipsize(lines[clamp - 1], limit, ell, false);
    }
    for (const ln of lines) {
      const e = extent(ln);
      if (tov && e.r > limit + 0.5) ellipsize(ln, limit, ell, true);
      else if (e.r > clip.x + clip.w + 0.5) ln.g = ln.g.filter((g) => Number.isNaN(g.l) || g.l < clip.x + clip.w);
    }
    // Lines out of the clip go; a text whose first line is out goes whole.
    const kept = [];
    for (const ln of lines) {
      const out = !Number.isNaN(ln.top) && (ln.top >= clip.y + clip.h - 0.5 || ln.bottom <= clip.y + 0.5);
      if (out) break;
      kept.push(ln);
    }
    const drawn = kept.filter((ln) => ln.g.length > 0 && !Number.isNaN(ln.top));
    if (drawn.length === 0) return;
    const firstAt = kept.indexOf(drawn[0]);
    const lastAt = kept.indexOf(drawn[drawn.length - 1]);
    const lead = drawn[0];
    const tail = drawn[drawn.length - 1];
    const L =
      cs.lineHeight && cs.lineHeight !== "normal"
        ? px(cs.lineHeight)
        : drawn.length > 1
          ? (tail.top - lead.top) / (lastAt - firstAt || 1)
          : lead.h || px(cs.fontSize) * 1.2;
    let left = Infinity;
    let right = -Infinity;
    for (const ln of kept) {
      const e = extent(ln);
      left = Math.min(left, e.l);
      right = Math.max(right, e.r);
    }
    if (!Number.isFinite(left) || right <= left) return;
    const top = lead.top - (L - lead.h) / 2 - firstAt * L;
    const bottom = tail.bottom + (L - tail.h) / 2 + (kept.length - 1 - lastAt) * L;
    // Runs: the glyphs' text by marks, "\n" between lines.
    const pieces = [];
    kept.forEach((ln, i) => {
      for (const g of ln.g) pieces.push({ s: g.s, m: g.m });
      if (i < kept.length - 1) pieces.push({ s: "\n", m: pieces.length ? pieces[pieces.length - 1].m : m0 });
    });
    const merged = [];
    for (const p of pieces) {
      const lastP = merged[merged.length - 1];
      if (lastP && (p.s === "\n" || runKey(lastP.m) === runKey(p.m))) lastP.s += p.s;
      else merged.push({ s: p.s, m: p.m });
    }
    const node = {
      kind: "text",
      el: idx,
      box: tidy({ x: left, y: top, w: right - left, h: bottom - top }),
      runs: [],
      family: m0.family,
      size: m0.size,
      weight: m0.weight,
      color: m0.color || "#000000",
      align: alignOf(cs),
      lineHeight: r2(L),
      lines: kept.length,
    };
    const textRuns = merged.filter((p) => /[^\n]/.test(p.s));
    const shared = {};
    for (const k of MARK_KEYS) {
      const first = textRuns.length ? textRuns[0].m[k] : m0[k];
      shared[k] = textRuns.every((p) => p.m[k] === first) ? first : m0[k];
    }
    node.family = shared.family;
    node.size = shared.size;
    node.weight = shared.weight;
    node.color = shared.color || node.color;
    if (shared.italic) node.italic = true;
    if (shared.tracking) node.tracking = shared.tracking;
    if (shared.caps) node.caps = true;
    for (const p of merged) {
      const run = { text: p.s };
      const m = p.m;
      if (m.family !== shared.family) run.family = m.family;
      if (m.size !== shared.size) run.size = m.size;
      if (m.weight !== shared.weight) run.weight = m.weight;
      if (m.italic !== shared.italic) run.italic = m.italic;
      if (m.color !== shared.color && m.color) run.color = m.color;
      if (m.tracking !== shared.tracking) run.tracking = m.tracking;
      if (m.caps !== shared.caps) run.caps = m.caps;
      if (m.underline) run.underline = true;
      if (m.strike) run.strike = true;
      if (m.link) run.link = m.link;
      if (m.highlight) run.highlight = m.highlight;
      node.runs.push(run);
    }
    add(node, z, op);
  }

  // ── The walk ─────────────────────────────────────────────────────────────
  let rotated = false;
  function visit(el, st) {
    if (full) return;
    const tag = el.localName;
    if (el.namespaceURI === SVG_NS && tag !== "svg") return;
    const cs = style(el);
    if (cs.display === "none") return;
    const ov = parseFloat(cs.opacity);
    const op = st.opacity * (Number.isFinite(ov) ? ov : 1);
    if (op <= 0.004) return;
    const idx = index.has(el) ? index.get(el) : st.host;
    const pos = cs.position;
    let clips = st.clips;
    if (pos === "fixed") clips = [];
    else if (pos === "absolute") {
      const cb = el.offsetParent;
      clips = cb ? clips.filter((k) => k.el === cb || k.el.contains(cb)) : [];
    }
    let z = st.z;
    if (pos !== "static" && st.z === 0) {
      const zi = parseInt(cs.zIndex, 10);
      z = Number.isFinite(zi) && zi !== 0 ? zi : 0.5;
    }
    if (!rotated && cs.transform && cs.transform !== "none") {
      const m = /^matrix\(\s*[^,]+,\s*([^,]+),\s*([^,]+)/.exec(cs.transform);
      if (!m || Math.abs(parseFloat(m[1])) > 0.001 || Math.abs(parseFloat(m[2])) > 0.001) {
        rotated = true;
        note("Rotated or skewed elements are drawn upright, over their whole box");
      }
    }
    const b = rectOf(el.getBoundingClientRect());
    const clip = clips.reduce((c, k) => (c ? meet(c, k.rect) : null), page);
    const round = clips.length ? clips[clips.length - 1] : null;
    const check = tag === "input" && /^(checkbox|radio)$/i.test(el.getAttribute("type") || "") && cs.appearance !== "none";
    if (cs.visibility === "visible" && clip) {
      if (tag === "hr") emitHr(el, cs, b, clip, op, z, idx);
      else if (!check && !boxed.has(el) && !spread.has(el) && cs.display !== "contents") emitBox(el, cs, b, clip, op, z, idx);
      if (tag === "img") emitImage(el, cs, b, clip, op, z, idx, round && round.radius > 0 ? round : null);
      else if (tag === "svg" && b.w > 0 && b.h > 0 && meet(b, clip)) {
        const svg = svgOf(el, cs, b);
        if (svg) add({ kind: "svg", el: idx, box: tidy(b), svg }, z, op);
      } else if (tag === "input" || tag === "textarea" || tag === "select") emitField(el, cs, b, clip, op, z, idx);
      if (cs.display === "list-item") emitMarker(el, cs, b, clip, op, z, idx);
    }
    if (REPLACED.has(tag) || tag === "svg") return;
    let inner = clips;
    const ox = cs.overflowX;
    const oy = cs.overflowY;
    if (ox !== "visible" || oy !== "visible") {
      const pad = inset(cs, b, false);
      const rect =
        ox === "visible"
          ? { x: -1e7, y: pad.y, w: 2e7, h: pad.h }
          : oy === "visible"
            ? { x: pad.x, y: -1e7, w: pad.w, h: 2e7 }
            : pad;
      inner = clips.concat([{ el, rect, radius: radiusOf(cs, b) }]);
    }
    const deco = cs.textDecorationLine || "";
    const escapes = pos === "absolute" || pos === "fixed" || cs.float !== "none" || /^inline-/.test(cs.display);
    const next = {
      opacity: op,
      clips: inner,
      z,
      host: idx,
      under: (!escapes && st.under) || deco.includes("underline"),
      strike: (!escapes && st.strike) || deco.includes("line-through"),
      link: (tag === "a" && linkOf(el)) || st.link,
    };
    if (!pseudoEls.has(el)) pseudo(el, "::before", next);
    if (ownsLines(el, cs)) emitText(el, cs, idx, { ...next, under: !escapes && st.under, strike: !escapes && st.strike }, op, z, b);
    for (const c of Array.from(el.children)) visit(c, next);
    if (!pseudoEls.has(el)) pseudo(el, "::after", next);
  }

  const top = { opacity: 1, clips: [], z: 0, host: -1, under: false, strike: false, link: null };
  // The page's background is its root's, or else its body's (CSS gives that to the whole page): a color is the
  // layout's background, a gradient a box under everything. A body with a background of its own under a root's paints
  // its own box.
  const rootCs = style(root);
  const bodyCs = style(body);
  const painted = (cs) => !!hex(cs.backgroundColor) || (!!cs.backgroundImage && cs.backgroundImage !== "none");
  const canvasCs = painted(rootCs) ? rootCs : bodyCs;
  const background = hex(canvasCs.backgroundColor);
  const canvasImage =
    canvasCs.backgroundImage && canvasCs.backgroundImage !== "none" ? backgroundOf(canvasCs.backgroundImage) : null;
  if (canvasImage && canvasImage.gradient) add({ kind: "box", el: -1, box: tidy(page), gradient: canvasImage.gradient }, 0, 1);
  if (canvasCs === rootCs && painted(bodyCs)) emitBox(body, bodyCs, rectOf(body.getBoundingClientRect()), page, 1, 0, -1);
  pseudo(body, "::before", top);
  emitText(body, bodyCs, -1, top, 1, 0, rectOf(body.getBoundingClientRect()));
  for (const c of Array.from(body.children)) visit(c, top);
  pseudo(body, "::after", top);

  if (full) note("Only the first " + MAX_NODES + " pieces were kept");
  const left = Object.keys(counts).map((k) => counts[k] + " " + k);
  if (left.length) notes.unshift("Left out (a screen has no scripts, frames or media): " + left.join(", "));
  const order = nodes.map((n, i) => i).sort((a, b) => layers[a] - layers[b] || a - b);
  return {
    width,
    height,
    ...(background ? { background } : {}),
    source,
    elements,
    nodes: order.map((i) => nodes[i]),
    notes,
  };
}`;

/**
 * The capture (ADR 0276 §3): the source of a function the runner calls on the agent's tab, in a world of its own, as
 * `(${PAGE_SNAPSHOT_SCRIPT})({ sheets })` (CDP `Runtime.evaluate`, `awaitPromise` and `returnByValue`); `sheets` is
 * the text of the tab's style sheets from other origins by address, which the page can't read itself. It returns a
 * `PageSnapshot` whose markup a layout reads again:
 *
 * - The body's elements as they are now: scripts, frames, videos, canvases and hidden elements left out (a frame,
 *   video or canvas leaves an empty box of its size, a video its poster), every picture at one absolute address with
 *   the size it is drawn at, links and `url()`s absolute, form fields' values, checks and choices written into their
 *   attributes (a password as dots), inline SVG kept.
 * - One `<style>` with the rules of `document.styleSheets` (and adopted ones) that match an element kept: `@media` and
 *   `@supports` that hold now flattened, cascade layers and container queries kept, rules only a pointer or focus
 *   would match left out, web fonts by address left out (their families stay named in the rules). The page's
 *   `<html>` and `<body>` carry no attributes in a layout, so the parts of a selector that matched them by class,
 *   id or attribute are written as plain `html` and `body`, and their inline styles become rules.
 * - Within `PAGE_LAYOUT_LIMITS.html`: what lies farthest from the part of the page on screen goes first; then the
 *   markup is cut and the notes say so.
 */
export const PAGE_SNAPSHOT_SCRIPT = String.raw`async function (input) {
  "use strict";
  const LIMIT = ${PAGE_LAYOUT_LIMITS.html};
  const MAX_DATA_URL = 100000;
  const MAX_FONT_DATA = 300000;
  const doc = document;
  const notes = [];
  const said = new Set();
  const note = (text) => {
    if (!said.has(text)) {
      said.add(text);
      notes.push(text);
    }
  };
  const sheets = input && input.sheets && typeof input.sheets === "object" ? input.sheets : {};
  const body = doc.body;
  if (!body || body.localName !== "body") throw new Error("The page has no body to capture");
  const absolute = (u, base) => {
    try {
      return new URL(u, base || doc.baseURI).href;
    } catch (e) {
      return u;
    }
  };
  const fixUrls = (text, base) =>
    String(text).replace(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi, (all, q, u) => {
      const v = u.trim();
      if (!v || /^(data:|#|[a-z][a-z0-9+.-]*:)/i.test(v)) return all;
      return 'url("' + absolute(v, base).replace(/"/g, "%22") + '")';
    });

  // ── The elements, copied inertly ────────────────────────────────────────
  const inert = doc.implementation.createHTMLDocument("");
  const copy = inert.importNode(body, true);
  inert.documentElement.replaceChild(copy, inert.body);
  for (const a of Array.from(doc.documentElement.attributes)) {
    try {
      inert.documentElement.setAttribute(a.name, a.value);
    } catch (e) {}
  }
  const live = [body].concat(Array.from(body.querySelectorAll("*")));
  const dead = [copy].concat(Array.from(copy.querySelectorAll("*")));
  if (live.length !== dead.length) throw new Error("The page changed while it was read");
  const scrollTop = scrollY;
  const viewTop = scrollTop;
  const viewBottom = scrollTop + innerHeight;
  const counts = {};
  const count = (k) => (counts[k] = (counts[k] || 0) + 1);
  const gone = new Set();
  const within = (el) => {
    for (let p = el; p; p = p.parentElement) if (gone.has(p)) return false;
    return true;
  };
  const sizeOf = (el) => {
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width * 100) / 100, h: Math.round(r.height * 100) / 100 };
  };
  const addStyle = (el, decl) => {
    const mine = el.getAttribute("style");
    el.setAttribute("style", (mine ? mine.replace(/;\s*$/, "") + ";" : "") + decl);
  };
  /** An element that can't be kept (a frame, a canvas…) leaves an empty box of its size, with its classes. */
  function emptyBox(src, dst, cs) {
    const box = inert.createElement("div");
    for (const name of ["id", "class", "style"]) {
      const v = dst.getAttribute(name);
      if (v !== null) box.setAttribute(name, v);
    }
    const s = sizeOf(src);
    const display = cs.display === "inline" ? "inline-block" : cs.display;
    addStyle(box, "display:" + display + ";width:" + s.w + "px;height:" + s.h + "px");
    dst.replaceWith(box);
    return box;
  }
  let shadows = 0;
  let bigData = 0;
  for (let i = 0; i < live.length; i++) {
    const src = live[i];
    const dst = dead[i];
    if (!within(dst)) continue;
    if (src.shadowRoot) shadows++;
    const tag = src.localName;
    if (/^(script|noscript|template|link|meta|base|style|audio|object|embed|portal|frame|frameset)$/.test(tag)) {
      if (tag === "script" || tag === "object" || tag === "embed" || tag === "audio") count(tag);
      dst.remove();
      gone.add(dst);
      continue;
    }
    const cs = getComputedStyle(src);
    if (cs.display === "none" && tag !== "svg" && i > 0) {
      dst.remove();
      gone.add(dst);
      continue;
    }
    for (const a of Array.from(dst.attributes)) {
      const name = a.name.toLowerCase();
      if (
        name.startsWith("on") ||
        name === "srcdoc" ||
        name === "nonce" ||
        (/^(href|src|action|formaction|xlink:href|data|poster)$/.test(name) && /^\s*javascript:/i.test(a.value))
      ) {
        dst.removeAttribute(a.name);
      } else if (name === "style" && /url\(/i.test(a.value)) {
        dst.setAttribute("style", fixUrls(a.value, doc.baseURI));
      }
    }
    if (tag === "iframe" || tag === "canvas") {
      count(tag);
      gone.add(dst);
      emptyBox(src, dst, cs);
      continue;
    }
    if (tag === "video") {
      count("video");
      gone.add(dst);
      const poster = src.getAttribute("poster");
      if (poster) {
        const img = inert.createElement("img");
        for (const name of ["id", "class", "style"]) {
          const v = dst.getAttribute(name);
          if (v !== null) img.setAttribute(name, v);
        }
        img.setAttribute("src", absolute(poster));
        const s = sizeOf(src);
        addStyle(img, "width:" + s.w + "px;height:" + s.h + "px;object-fit:" + cs.objectFit);
        dst.replaceWith(img);
      } else emptyBox(src, dst, cs);
      continue;
    }
    if (tag === "img") {
      let url = src.currentSrc || src.src || "";
      if (url && /^data:/i.test(url) && url.length > MAX_DATA_URL) {
        bigData++;
        url = "";
      }
      if (url) dst.setAttribute("src", url);
      else dst.removeAttribute("src");
      for (const name of ["srcset", "sizes", "loading", "decoding", "fetchpriority"]) dst.removeAttribute(name);
      const s = sizeOf(src);
      addStyle(dst, "width:" + s.w + "px;height:" + s.h + "px");
      continue;
    }
    if (tag === "source" && src.parentElement && src.parentElement.localName === "picture") {
      dst.remove();
      gone.add(dst);
      continue;
    }
    if (tag === "a" && src.hasAttribute("href") && dst.hasAttribute("href")) dst.setAttribute("href", src.href);
    if (tag === "input") {
      const type = (src.getAttribute("type") || "").toLowerCase();
      if (type === "checkbox" || type === "radio") {
        if (src.checked) dst.setAttribute("checked", "");
        else dst.removeAttribute("checked");
      } else if (type === "password") dst.setAttribute("value", src.value ? "•".repeat(8) : "");
      else if (type !== "file" && type !== "image") dst.setAttribute("value", src.value);
      if (type === "image" && src.src) dst.setAttribute("src", src.src);
    } else if (tag === "textarea") dst.textContent = src.value;
    else if (tag === "select") {
      const options = Array.from(dst.querySelectorAll("option"));
      Array.from(src.querySelectorAll("option")).forEach((o, k) => {
        if (!options[k]) return;
        if (o.selected) options[k].setAttribute("selected", "");
        else options[k].removeAttribute("selected");
      });
    }
  }
  if (bigData) note(bigData + " picture(s) written into the page itself were too large to keep: their boxes stay");
  if (shadows) note("What " + shadows + " element(s) draw from their own shadow trees was left out");
  const comments = inert.createTreeWalker(copy, NodeFilter.SHOW_COMMENT);
  const drop = [];
  for (let c = comments.nextNode(); c; c = comments.nextNode()) drop.push(c);
  for (const c of drop) c.remove();

  // ── The rules that apply ────────────────────────────────────────────────
  const DYNAMIC = /:(hover|active|focus|focus-visible|focus-within|visited|target|target-within|user-invalid|user-valid|autofill|-webkit-autofill|defined|popover-open|modal|fullscreen|picture-in-picture|playing|paused)\b/i;
  const PSEUDO_ELEMENT = /::?(before|after|placeholder|marker|selection|first-line|first-letter|backdrop|file-selector-button|cue|part\([^)]*\)|slotted\([^)]*\)|highlight\([^)]*\)|view-transition[a-z-]*(\([^)]*\))?|-webkit-[a-z-]+(\([^)]*\))?|-moz-[a-z-]+)/gi;
  function split(text, sep) {
    const out = [];
    let depth = 0;
    let quote = "";
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quote) {
        if (ch === "\\") i++;
        else if (ch === quote) quote = "";
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth--;
      else if (ch === sep && depth === 0) {
        out.push(text.slice(start, i).trim());
        start = i + 1;
      }
    }
    out.push(text.slice(start).trim());
    return out.filter((s) => s !== "");
  }
  /** A selector's compounds and the combinators between them. */
  function compoundsOf(sel) {
    const parts = [];
    let depth = 0;
    let quote = "";
    let cur = "";
    for (let i = 0; i < sel.length; i++) {
      const ch = sel[i];
      if (quote) {
        cur += ch;
        if (ch === "\\") cur += sel[++i] || "";
        else if (ch === quote) quote = "";
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      if (ch === "(" || ch === "[") depth++;
      if (ch === ")" || ch === "]") depth--;
      if (depth === 0 && /[\s>+~]/.test(ch)) {
        if (cur) parts.push(cur);
        cur = "";
        let comb = ch;
        while (i + 1 < sel.length && /[\s>+~]/.test(sel[i + 1])) comb += sel[++i];
        parts.push(comb.trim() || " ");
        continue;
      }
      cur += ch;
    }
    if (cur) parts.push(cur);
    return parts;
  }
  const root = inert.documentElement;
  const htmlTag = /^(html|:root)/i;
  let folded = false;
  /** The selector as a layout's page reads it: what matched the <html> or <body> by more than its tag, plain. */
  function plain(sel) {
    const parts = compoundsOf(sel);
    let changed = false;
    for (let i = 0; i < parts.length; i += 2) {
      const c = parts[i];
      if (c.includes("&")) return sel;
      const bare = c.replace(PSEUDO_ELEMENT, "");
      if (!/[.#[:]/.test(bare) || /^:root$/i.test(bare) || /^html$|^body$/i.test(bare)) continue;
      let to = null;
      try {
        if (htmlTag.test(bare) || root.matches(bare)) to = "html";
        else if (copy.matches(bare)) to = "body";
      } catch (e) {
        return sel;
      }
      if (to) {
        parts[i] = to + (c.match(PSEUDO_ELEMENT) || []).join("");
        changed = true;
      }
    }
    if (!changed) return sel;
    folded = true;
    return parts.join("").replace(/\s+/g, " ").trim();
  }
  const matchCache = new Map();
  function matches(sel) {
    if (matchCache.has(sel)) return matchCache.get(sel);
    let ok = false;
    if (!DYNAMIC.test(sel)) {
      let bare = sel.replace(PSEUDO_ELEMENT, "").trim() || "*";
      if (/[>+~]$/.test(bare)) bare += "*";
      try {
        ok = !!inert.querySelector(bare);
      } catch (e) {
        ok = false;
      }
    }
    matchCache.set(sel, ok);
    return ok;
  }
  const fontsLeft = new Set();
  let sheetsLeft = [];
  function ruleText(rule, base, out) {
    if (rule instanceof CSSStyleRule) {
      const kept = [];
      for (const sel of split(rule.selectorText, ",")) {
        if (!matches(sel)) continue;
        for (const s of [sel, plain(sel)]) if (!kept.includes(s)) kept.push(s);
      }
      if (kept.length === 0) return;
      let inner = rule.style.cssText;
      if (rule.cssRules && rule.cssRules.length) for (const r of Array.from(rule.cssRules)) inner += r.cssText;
      out.push(kept.join(",") + "{" + fixUrls(inner, base) + "}");
      return;
    }
    if (rule instanceof CSSMediaRule) {
      let holds = false;
      try {
        holds = matchMedia(rule.media.mediaText || "all").matches;
      } catch (e) {}
      if (holds) for (const r of Array.from(rule.cssRules)) ruleText(r, base, out);
      return;
    }
    if (typeof CSSSupportsRule !== "undefined" && rule instanceof CSSSupportsRule) {
      let holds = false;
      try {
        holds = CSS.supports(rule.conditionText);
      } catch (e) {}
      if (holds) for (const r of Array.from(rule.cssRules)) ruleText(r, base, out);
      return;
    }
    if (rule instanceof CSSImportRule) {
      let holds = true;
      try {
        holds = !rule.media.mediaText || matchMedia(rule.media.mediaText).matches;
      } catch (e) {}
      if (holds && rule.styleSheet) sheetText(rule.styleSheet, absolute(rule.href, base), out);
      return;
    }
    if (rule instanceof CSSFontFaceRule) {
      const srcs = rule.style.getPropertyValue("src");
      const urls = srcs.match(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi) || [];
      if (urls.length && urls.every((u) => /url\(\s*['"]?data:/i.test(u)) && rule.cssText.length <= MAX_FONT_DATA) {
        out.push(rule.cssText);
      } else {
        const family = rule.style.getPropertyValue("font-family").replace(/^["']|["']$/g, "");
        if (family) fontsLeft.add(family);
      }
      return;
    }
    const kind = rule.constructor && rule.constructor.name;
    if (kind === "CSSLayerBlockRule" || kind === "CSSContainerRule" || kind === "CSSScopeRule") {
      const inner = [];
      for (const r of Array.from(rule.cssRules)) ruleText(r, base, inner);
      if (inner.length === 0) return;
      const head =
        kind === "CSSLayerBlockRule"
          ? "@layer" + (rule.name ? " " + rule.name : "")
          : kind === "CSSContainerRule"
            ? "@container " + rule.conditionText
            : rule.cssText.slice(0, rule.cssText.indexOf("{")).trim();
      out.push(head + "{" + inner.join("") + "}");
      return;
    }
    if (kind === "CSSStartingStyleRule" || kind === "CSSPageRule" || kind === "CSSNamespaceRule") return;
    out.push(fixUrls(rule.cssText, base));
  }
  function sheetText(sheet, base, out) {
    try {
      if (sheet.disabled) return;
      const media = sheet.media && sheet.media.mediaText;
      if (media && !matchMedia(media).matches) return;
    } catch (e) {}
    let rules = null;
    try {
      rules = sheet.cssRules;
    } catch (e) {
      rules = null;
    }
    if (!rules) {
      const href = sheet.href || base;
      const text = href ? sheets[href] : undefined;
      if (typeof text === "string") {
        try {
          const made = new CSSStyleSheet({ baseURL: href });
          made.replaceSync(text);
          rules = made.cssRules;
        } catch (e) {
          rules = null;
        }
      }
      if (!rules) {
        let host = href || "another site";
        try {
          host = new URL(href).host;
        } catch (e) {}
        sheetsLeft.push(host);
        return;
      }
    }
    for (const r of Array.from(rules)) ruleText(r, sheet.href || base, out);
  }
  function styleText() {
    const out = [];
    sheetsLeft = [];
    for (const which of [
      [doc.documentElement, "html"],
      [body, "body"],
    ]) {
      const el = which[0];
      const decl = el.style && el.style.cssText ? fixUrls(el.style.cssText, doc.baseURI) : "";
      const dir = (el.getAttribute("dir") || "").toLowerCase();
      const all = (decl ? decl.replace(/;\s*$/, "") + ";" : "") + (dir === "rtl" ? "direction:rtl;" : "");
      if (all) out.push(which[1] + "{" + all + "}");
    }
    for (const sheet of Array.from(doc.styleSheets)) sheetText(sheet, sheet.href || doc.baseURI, out);
    for (const sheet of Array.from(doc.adoptedStyleSheets || [])) sheetText(sheet, doc.baseURI, out);
    return out.join("\n").replace(/<\/(style)/gi, "<\\/$1");
  }

  // ── Within the limit ────────────────────────────────────────────────────
  let rules = styleText();
  let markup = copy.innerHTML;
  const total = () => rules.length + markup.length + 15;
  if (total() > LIMIT) {
    const pairs = [];
    for (let i = 1; i < live.length; i++) {
      const dst = dead[i];
      if (!within(dst) || dst.parentElement === null) continue;
      const r = live[i].getBoundingClientRect();
      const fixed = getComputedStyle(live[i]).position === "fixed";
      const top = r.top + scrollTop;
      const bottom = r.bottom + scrollTop;
      const away = fixed ? 0 : Math.max(0, top - viewBottom, viewTop - bottom);
      pairs.push({ dst, away });
    }
    const awayOf = new Map(pairs.map((p) => [p.dst, p.away]));
    const roots = pairs.filter((p) => p.away > 0 && !(awayOf.get(p.dst.parentElement) > 0));
    roots.sort((a, b) => b.away - a.away);
    let length = total();
    let pruned = 0;
    for (const p of roots) {
      if (length <= LIMIT) break;
      length -= p.dst.outerHTML.length;
      p.dst.remove();
      pruned++;
    }
    if (pruned) {
      rules = styleText();
      markup = copy.innerHTML;
      note("The page was too long: " + pruned + " part(s) farthest from what was on screen were left out");
    }
  }
  if (total() > LIMIT) {
    const room = Math.max(0, LIMIT - rules.length - 15);
    if (room < 1000) {
      rules = rules.slice(0, Math.max(0, LIMIT - Math.min(markup.length, LIMIT / 2) - 15));
      rules = rules.slice(0, rules.lastIndexOf("}") + 1);
    }
    const left = Math.max(0, LIMIT - rules.length - 15);
    if (markup.length > left) {
      markup = markup.slice(0, left);
      markup = markup.slice(0, markup.lastIndexOf(">") + 1);
    }
    note("The capture was cut at " + LIMIT + " characters");
  }
  const left = Object.keys(counts).map((k) => counts[k] + " " + k);
  if (left.length) notes.unshift("Left out (a capture has no scripts, frames or media): " + left.join(", "));
  if (fontsLeft.size) {
    note("Web fonts by address were left out: " + Array.from(fontsLeft).slice(0, 8).join(", "));
  }
  if (sheetsLeft.length) {
    note("Style sheets that couldn't be read were left out: " + Array.from(new Set(sheetsLeft)).slice(0, 8).join(", "));
  }
  if (folded) note("Classes and attributes of the page's <html> and <body> were folded into its rules");
  if (scrollTop > 0) note("The tab was scrolled " + Math.round(scrollTop) + " px down");
  const title = (doc.title || "").trim();
  return {
    html: "<style>" + rules + "</style>" + markup,
    width: Math.round(innerWidth),
    height: Math.round(innerHeight),
    url: location.href,
    ...(title ? { title: title.slice(0, 300) } : {}),
    notes,
  };
}`;
