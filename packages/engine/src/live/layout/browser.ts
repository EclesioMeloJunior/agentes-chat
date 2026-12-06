import type { PageLayout, PageNode, PageRect, PageTextNode, PageTextRun } from "@agenteschat/adapters/page-layout";
import { type FontRef, type FontWeight, type LiveGroup, newId, type RichDoc, type RichRun } from "@agenteschat/live";
import type { ImagePiece, LayoutResult, PictureRequest, Piece, PieceTextStyle } from "./types";

/**
 * A screen as a browser drew it (ADR 0276 §1), turned into the pieces `add_html` places (ADR 0220 §4): each box, line,
 * text, picture and SVG at the place the browser put it, each naming its element (`src`), grouped as the markup
 * nests. A text keeps the browser's line breaks, so the canvas draws the same lines, and is given a little room past
 * its last letter so a font drawn a hair wider never wraps it again.
 */

/** What the conversion needs from the file: its fonts by family name. */
export interface BrowserLayoutOptions {
  fontNamed: (family: string) => FontRef | null;
}

/** The pieces, and the pictures they name (by `ImagePiece.picture`) for the caller to bring into the file. */
export interface BrowserLayoutResult {
  layout: LayoutResult;
  pictures: PictureRequest[];
}

/** Room past a text's last letter, in ems: the canvas's own drawing may be a little wider than the browser's. */
const TEXT_SLACK_EM = 0.6;

const round = (n: number) => Math.round(n * 100) / 100;
const box = (r: PageRect) => ({ x: round(r.x), y: round(r.y), w: round(Math.max(0, r.w)), h: round(Math.max(0, r.h)) });

function weightOf(n: number | undefined): FontWeight {
  const w = Math.round((n ?? 400) / 100) * 100;
  return Math.min(900, Math.max(100, w)) as FontWeight;
}

/** Letter spacing in px as the canvas keeps it: thousandths of the size (-200 to 1000). */
function trackingOf(px: number | undefined, size: number): number | undefined {
  if (!px || !size) return undefined;
  const t = Math.round((px / size) * 1000);
  return t === 0 ? undefined : Math.max(-200, Math.min(1000, t));
}

/** A color with the element's opacity folded into its alpha (the canvas has no opacity of its own for these). */
export function withOpacity(color: string | undefined, opacity: number | undefined): string | undefined {
  if (!color || opacity === undefined || opacity >= 1) return color;
  const hex = color.replace(/^#/, "");
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(full)) return color;
  const alpha = full.length === 8 ? Number.parseInt(full.slice(6), 16) / 255 : 1;
  const a = Math.max(0, Math.min(255, Math.round(alpha * opacity * 255)));
  return `#${full.slice(0, 6)}${a.toString(16).padStart(2, "0")}`;
}

function textOf(
  node: PageTextNode,
  fontNamed: BrowserLayoutOptions["fontNamed"],
): { text: RichDoc; style: PieceTextStyle } {
  const font = fontNamed(node.family) ?? undefined;
  const color = withOpacity(node.color, node.opacity);
  const style: PieceTextStyle = {
    ...(font ? { font } : {}),
    size: round(node.size),
    weight: weightOf(node.weight),
    ...(color ? { color } : {}),
    align: node.align,
    valign: "top",
    lineHeight: Math.max(0.8, Math.min(3, round(node.lineHeight / Math.max(1, node.size)))),
    ...(trackingOf(node.tracking, node.size) !== undefined ? { tracking: trackingOf(node.tracking, node.size) } : {}),
    ...(node.caps ? { caps: true } : {}),
  };
  const runOf = (run: PageTextRun): RichRun => {
    const out: RichRun = { text: run.text };
    if (run.family && run.family !== node.family) {
      const f = fontNamed(run.family);
      if (f) out.font = f;
    }
    if (run.size !== undefined && Math.abs(run.size - node.size) > 0.01) out.size = round(run.size);
    if (run.weight !== undefined && weightOf(run.weight) !== style.weight) out.weight = weightOf(run.weight);
    if (run.italic && !node.italic) out.italic = true;
    if (run.color && run.color !== node.color) {
      const c = withOpacity(run.color, node.opacity);
      if (c) out.color = c;
    }
    if (run.underline) out.underline = true;
    if (run.strike) out.strike = true;
    const tracking = trackingOf(run.tracking, run.size ?? node.size);
    if (tracking !== undefined && tracking !== style.tracking) out.tracking = tracking;
    if (run.caps && !node.caps) out.caps = true;
    if (run.link && /^(https?:|mailto:)/i.test(run.link)) out.link = run.link.slice(0, 2048);
    if (run.highlight) out.highlight = run.highlight;
    return out;
  };
  // An italic text as a whole is italic in every run (the canvas's text style has no slant of its own).
  const runs = node.runs.filter((r) => r.text).map((r) => ({ ...runOf(r), ...(node.italic ? { italic: true } : {}) }));
  return { text: [{ align: node.align, runs: runs.length ? (runs as RichRun[]) : [{ text: "" }] }], style };
}

/** The text's box with room past its last letter, on the side its alignment leaves free. */
function textBox(node: PageTextNode) {
  const b = box(node.box);
  const slack = Math.ceil(node.size * TEXT_SLACK_EM);
  const x = node.align === "center" ? b.x - slack / 2 : node.align === "right" ? b.x - slack : b.x;
  return { x: round(x), y: b.y, w: round(b.w + slack), h: b.h };
}

/**
 * Groups as the markup nests: an element that holds two pieces or more becomes a group when it draws something of its
 * own (a box or a line) or has a name (its `id` or `data-name`); each piece goes in the nearest one around it. The
 * elements without a group pass their pieces up.
 */
function groupsOf(page: PageLayout, pieces: Piece[]): LiveGroup[] {
  const parentOf = (el: number) => (el >= 0 && el < page.elements.length ? (page.elements[el]?.parent ?? -1) : -1);
  const held = new Map<number, number>();
  const own = new Set<number>();
  for (const piece of pieces) {
    const el = piece.src ?? -1;
    if (piece.kind === "box" || piece.kind === "line") own.add(el);
    for (let at = el, guard = 0; at >= 0 && guard < 200; at = parentOf(at), guard++) {
      held.set(at, (held.get(at) ?? 0) + 1);
    }
  }
  const grouped = new Map<number, string>();
  for (const [el, count] of held) {
    if (count < 2) continue;
    if (own.has(el) || page.elements[el]?.name) grouped.set(el, newId());
  }
  const nearest = (el: number): number | null => {
    for (let at = el, guard = 0; at >= 0 && guard < 200; at = parentOf(at), guard++) if (grouped.has(at)) return at;
    return null;
  };
  const groups: LiveGroup[] = [];
  for (const [el, id] of grouped) {
    const up = nearest(parentOf(el));
    const name = page.elements[el]?.name;
    groups.push({ id, ...(name ? { name } : {}), ...(up !== null ? { parent: grouped.get(up) as string } : {}) });
  }
  for (const piece of pieces) {
    const at = nearest(piece.src ?? -1);
    if (at !== null) piece.group = grouped.get(at) as string;
  }
  return groups;
}

/** Turns what the browser drew into pieces. */
export function browserLayout(page: PageLayout, opts: BrowserLayoutOptions): BrowserLayoutResult {
  const pieces: Piece[] = [];
  const pictures: PictureRequest[] = [];
  const bySrc = new Map<string, string>();
  const picture = (
    request: { kind: "src"; src: string; alt?: string } | { kind: "svg"; svg: string },
    dedupe: string,
  ) => {
    const known = bySrc.get(dedupe);
    if (known) return known;
    const key = `b${pictures.length}`;
    pictures.push({ ...request, key } as PictureRequest);
    bySrc.set(dedupe, key);
    return key;
  };
  for (const node of page.nodes as PageNode[]) {
    switch (node.kind) {
      case "box": {
        const fill = withOpacity(node.fill, node.opacity);
        const stroke = node.border ? withOpacity(node.border.color, node.opacity) : undefined;
        pieces.push({
          kind: "box",
          box: box(node.box),
          src: node.el,
          ...(fill ? { fill } : {}),
          ...(node.gradient
            ? {
                gradient: {
                  from: withOpacity(node.gradient.from, node.opacity) ?? node.gradient.from,
                  to: withOpacity(node.gradient.to, node.opacity) ?? node.gradient.to,
                  angle: node.gradient.angle,
                },
              }
            : {}),
          ...(node.border && stroke ? { stroke, strokeWidth: node.border.width } : {}),
          ...(node.border && node.border.style !== "solid" ? { dash: node.border.style } : {}),
          // A square corner is said: a rectangle on the canvas that names none is rounded.
          radius: round(node.radius ?? 0),
          ...(node.shadow ? { shadow: node.shadow } : {}),
        });
        break;
      }
      case "line":
        pieces.push({
          kind: "line",
          box: { x: round(node.box.x), y: round(node.box.y), w: round(node.box.w), h: round(node.box.h) },
          src: node.el,
          stroke: withOpacity(node.color, node.opacity) ?? node.color,
          width: node.width,
          ...(node.style !== "solid" ? { dash: node.style } : {}),
        });
        break;
      case "text": {
        const { text, style } = textOf(node, opts.fontNamed);
        pieces.push({ kind: "text", box: textBox(node), src: node.el, text, style });
        break;
      }
      case "image": {
        const key = picture({ kind: "src", src: node.src, ...(node.alt ? { alt: node.alt } : {}) }, `src:${node.src}`);
        const piece: ImagePiece = {
          kind: "image",
          box: box(node.box),
          src: node.el,
          picture: key,
          fit: node.fit === "contain" ? "contain" : "cover",
          ...(node.alt ? { alt: node.alt } : {}),
          ...(node.radius ? { radius: round(node.radius) } : {}),
          ...(node.opacity !== undefined && node.opacity < 1 ? { opacity: node.opacity } : {}),
        };
        pieces.push(piece);
        break;
      }
      case "svg": {
        const key = picture({ kind: "svg", svg: node.svg }, `svg:${node.svg}`);
        pieces.push({
          kind: "image",
          box: box(node.box),
          src: node.el,
          picture: key,
          fit: "contain",
          ...(node.opacity !== undefined && node.opacity < 1 ? { opacity: node.opacity } : {}),
        });
        break;
      }
    }
  }
  const groups = groupsOf(page, pieces);
  return {
    layout: {
      pieces,
      groups,
      arrows: [],
      width: round(page.width),
      height: round(page.height),
      notes: [...page.notes],
    },
    pictures,
  };
}
