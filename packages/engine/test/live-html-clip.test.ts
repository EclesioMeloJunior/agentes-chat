import { describe, expect, test } from "bun:test";
import type { RichDoc } from "@agenteschat/live";
import type { TextMeasurer } from "../src/fonts/library";
import { elementOrder, type HtmlElement, layoutHtml, markupRoot, parseHtml } from "../src/live/layout/html";
import type { LayoutResult, Piece, TextPiece } from "../src/live/layout/types";

/**
 * The server's layout of a screen (ADR 0276 §7, §2): each piece names the element it came from (`src`, the element's
 * place in the markup's document order), a line `text-overflow: ellipsis` cuts and a `line-clamp`'s last line end in
 * "…", and a box with `overflow` other than visible cuts what lies past its padding box.
 */

/** Every character half its size wide, a line exactly its size tall: widths a test can count. */
const counting = {
  width: (text: string, _face: unknown, size: number) => [...text].length * size * 0.5,
  extent: () => ({ ascent: 0.8, descent: 0.2 }),
} as unknown as TextMeasurer;

/** Laid out at 20px text (10 units a character), every picture 40×40. */
const layout = (html: string, width = 400): LayoutResult => {
  const parsed = parseHtml(html);
  return layoutHtml(parsed, {
    width,
    base: { size: 20 },
    fontNamed: () => null,
    measurer: counting,
    pictures: new Map(parsed.pictures.map((p) => [p.key, { w: 40, h: 40 }])),
    tables: false,
  });
};

const plain = (doc: RichDoc | undefined) => (doc ?? []).map((p) => p.runs.map((r) => r.text).join("")).join("\n");
const texts = (r: LayoutResult) => r.pieces.filter((p): p is TextPiece => p.kind === "text");
const textOf = (r: LayoutResult, start: string) => texts(r).find((p) => plain(p.text).startsWith(start));
const byFill = (r: LayoutResult, fill: string) => r.pieces.find((p) => p.kind === "box" && p.fill === fill);

const PAGE = `<!doctype html><html><head><title>T</title><style>.a { color: #123456 }</style></head><body>
<div class="a"><script>x()</script><svg viewBox="0 0 10 10"><g><path d="M0 0h10"/></g><circle r="2"/></svg>
<p>Hi <b>there</b></p><button>Go</button><h2>After</h2></div></body></html>`;

describe("elements are numbered in document order", () => {
  test("every element under the wrapper counts, from 0: heads, style sheets, scripts, skipped tags, an SVG's insides", () => {
    const root = markupRoot(PAGE);
    expect(root.getAttribute("data-agentes-root")).toBe("");
    const order = elementOrder(root);
    expect([...order].map(([el, i]) => [(el.localName ?? el.nodeName).toLowerCase(), i])).toEqual([
      ["html", 0],
      ["head", 1],
      ["title", 2],
      ["style", 3],
      ["body", 4],
      ["div", 5],
      ["script", 6],
      ["svg", 7],
      ["g", 8],
      ["path", 9],
      ["circle", 10],
      ["p", 11],
      ["b", 12],
      ["button", 13],
      ["h2", 14],
    ]);
    expect(order.has(root)).toBe(false);
  });

  test("parseHtml's elements carry the same places; the wrapper has none", () => {
    const parsed = parseHtml(PAGE);
    expect(parsed.root.index).toBe(-1);
    const seen: [string, number][] = [];
    const walk = (el: HtmlElement) => {
      seen.push([el.tag, el.index]);
      for (const c of el.children) if (typeof c !== "string") walk(c);
    };
    walk(parsed.root);
    // Skipped tags make no element here, and an SVG is one picture, yet the places are the markup's.
    expect(seen).toEqual([
      ["div", -1],
      ["html", 0],
      ["body", 4],
      ["div", 5],
      ["svg", 7],
      ["p", 11],
      ["b", 12],
      ["h2", 14],
    ]);
  });

  test("the markup is read as parseHtml reads it: a doctype and an XML declaration say nothing", () => {
    const root = markupRoot('<?xml version="1.0"?><!DOCTYPE html><p>One</p>');
    expect([...elementOrder(root)].map(([el, i]) => [el.localName, i])).toEqual([["p", 0]]);
  });
});

describe("each piece names its element (src)", () => {
  test("a picture, the text a block lays out, and a heading after skipped tags take their places", () => {
    const r = layout(PAGE);
    const image = r.pieces.find((p) => p.kind === "image");
    expect(image?.src).toBe(7);
    expect(textOf(r, "Hi there")?.src).toBe(11);
    expect(textOf(r, "After")?.src).toBe(14);
  });

  test("a box, a picture and a text in it, a box that is one text, a rule, and generated content's host", () => {
    const r = layout(`
      <style>.tag::after { content: "NEW"; display: inline-block; background: #ff0000; padding: 2px }</style>
      <div style="background:#eeeeee;padding:10px"><img src="a.png"><p style="margin:0">Body</p></div>
      <span style="display:inline-block;background:#00ff00;padding:4px">Badge</span>
      <hr>
      <p class="tag" style="margin:0">Label</p>`);
    // 0 style, 1 div, 2 img, 3 p, 4 span, 5 hr, 6 p.tag
    expect(byFill(r, "#eeeeee")?.src).toBe(1);
    expect(r.pieces.find((p) => p.kind === "image")?.src).toBe(2);
    expect(textOf(r, "Body")?.src).toBe(3);
    const badge = byFill(r, "#00ff00");
    expect(badge?.kind === "box" && plain(badge.text)).toBe("Badge");
    expect(badge?.src).toBe(4);
    expect(r.pieces.find((p) => p.kind === "line")?.src).toBe(5);
    expect(textOf(r, "Label")?.src).toBe(6);
    const generated = byFill(r, "#ff0000");
    expect(generated?.kind === "box" && plain(generated.text)).toBe("NEW");
    expect(generated?.src).toBe(6);
  });

  test("text at the markup's top names the one element that holds it, or nothing when no element does", () => {
    expect(texts(layout("<span>Only</span>"))[0]?.src).toBe(0);
    expect(texts(layout(" <b>Only</b> "))[0]?.src).toBe(0);
    const loose = texts(layout("Loose <b>words</b>"))[0];
    expect(plain(loose?.text)).toBe("Loose words");
    expect(loose && "src" in loose).toBe(false);
  });
});

describe("text-overflow: ellipsis", () => {
  const ELLIPSIS = "…";

  test("a line that doesn't wrap, in a box that clips, keeps what fits and ends in …", () => {
    const r = layout(
      '<div style="width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">abcdefghijklmnopqrstuvwxyz</div>',
    );
    const t = texts(r)[0];
    // 200 wide: 19 letters (190) and the … (10).
    expect(plain(t?.text)).toBe(`abcdefghijklmnopqrs${ELLIPSIS}`);
    expect(t?.box.x).toBe(0);
    expect(t?.box.h).toBe(20);
    expect(t?.box.w).toBeGreaterThanOrEqual(200);
    expect(t?.box.w).toBeLessThan(210);
    expect(t?.src).toBe(0);
    expect(r.notes.join(" ")).not.toMatch(/overflow|clamp/);
  });

  test("without clipping or with wrapping, the text stays whole", () => {
    const whole = "abcdefghijklmnopqrstuvwxyz";
    const visible = layout(`<div style="width:200px;white-space:nowrap;text-overflow:ellipsis">${whole}</div>`);
    expect(plain(texts(visible)[0]?.text)).toBe(whole);
    const wraps = layout(`<div style="width:200px;overflow:hidden;text-overflow:ellipsis">${whole} ${whole}</div>`);
    expect(plain(texts(wraps)[0]?.text)).toBe(`${whole} ${whole}`);
  });

  test("the cut keeps each run's marks, drops the space before the …, and never splits a character", () => {
    const r = layout(
      '<p style="margin:0;width:150px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><b>Ana</b> Souza: see you tomorrow</p>',
    );
    const t = texts(r)[0];
    expect(plain(t?.text)).toBe(`Ana Souza: see${ELLIPSIS}`);
    expect(t?.text[0]?.runs[0]).toEqual({ text: "Ana", weight: 700 });
    const faces = layout(
      `<div style="width:50px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${"\u{1F600}".repeat(10)}</div>`,
    );
    expect(plain(texts(faces)[0]?.text)).toBe(`${"\u{1F600}".repeat(4)}${ELLIPSIS}`);
  });

  test("a list row: the picture and the time keep their size, the message ends in … where the time begins", () => {
    const r = layout(
      `<div style="display:flex;width:300px;align-items:center;gap:10px">
        <img src="face.png" style="width:40px;height:40px">
        <div style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">A very long last message that never ends</div>
        <span style="flex-shrink:0">9:41</span>
      </div>`,
    );
    const message = textOf(r, "A very");
    expect(plain(message?.text)).toBe(`A very long last me${ELLIPSIS}`);
    expect(message?.box.x).toBe(50);
    expect(message?.src).toBe(2);
    const time = textOf(r, "9:41");
    expect(plain(time?.text)).toBe("9:41");
    expect(time?.box.x).toBe(260);
  });

  test("an icon before a text that doesn't wrap stays on its line, the text cut beside it", () => {
    const r = layout(
      '<div style="width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><img src="icon.png" style="width:20px;height:20px"> A title much longer than the row</div>',
    );
    const image = r.pieces.find((p) => p.kind === "image");
    const title = textOf(r, "A title");
    expect(image?.box.y).toBe(title?.box.y);
    expect(plain(title?.text).endsWith(ELLIPSIS)).toBe(true);
    expect(title?.box.x).toBeGreaterThanOrEqual(20);
  });

  test("a badge that is one text with an ellipsis is one box holding the cut text", () => {
    const r = layout(
      '<span style="display:inline-block;max-width:100px;background:#eeeeee;padding:0 5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Long label here</span>',
    );
    const badge = byFill(r, "#eeeeee");
    expect(badge?.kind === "box" && plain(badge.text)).toBe(`Long labe${ELLIPSIS}`);
    expect(badge?.src).toBe(0);
  });
});

describe("line clamp", () => {
  const ELLIPSIS = "…";
  const WORDS = "one two three four five six seven eight nine ten eleven twelve";

  test("-webkit-line-clamp keeps its lines, the last ending in … that fits, and the box is that many lines tall", () => {
    const r = layout(
      `<span style="width:200px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${WORDS}</span>`,
    );
    const t = texts(r)[0];
    // Lines of 200: "one two three four", "five six seven eight"; the second cut to fit its …
    expect(plain(t?.text)).toBe(`one two three four five six seven eigh${ELLIPSIS}`);
    expect(t?.box.h).toBe(40);
    expect(r.height).toBe(40);
  });

  test("line-clamp alone does the same; a text with fewer lines is left whole", () => {
    const clamped = layout(`<p style="margin:0;width:200px;line-clamp:3">${WORDS}</p>`);
    expect(plain(texts(clamped)[0]?.text)).toBe(`one two three four five six seven eight nine ten eleven${ELLIPSIS}`);
    expect(texts(clamped)[0]?.box.h).toBe(60);
    const short = layout('<p style="margin:0;width:200px;-webkit-line-clamp:3">one two</p>');
    expect(plain(texts(short)[0]?.text)).toBe("one two");
  });

  test("a clamped paragraph next to another keeps its own clamp", () => {
    const r = layout(
      `<div style="width:200px"><p style="margin:0">Title</p><p style="margin:0;-webkit-line-clamp:1">${WORDS}</p></div>`,
    );
    expect(plain(textOf(r, "Title")?.text)).toBe("Title");
    expect(plain(textOf(r, "one")?.text)).toBe(`one two three four${ELLIPSIS}`);
  });
});

describe("a box that clips", () => {
  const boxes = (r: LayoutResult) => r.pieces.filter((p): p is Piece => p.kind === "box");

  test("cuts at its padding box: what runs past it is cut, what lies wholly past it is left out", () => {
    const r = layout(`
      <div style="box-sizing:border-box;width:120px;height:100px;overflow:hidden;border:10px solid #000000">
      <div style="height:50px;background:#ff0000"></div>
      <div style="height:60px;background:#00ff00"></div>
      <div style="height:40px;background:#0000ff"></div>
      <p style="margin:0">gone</p>
    </div>`);
    expect(boxes(r).map((b) => b.box)).toEqual([
      { x: 0, y: 0, w: 120, h: 100 },
      { x: 10, y: 10, w: 100, h: 50 },
      { x: 10, y: 60, w: 100, h: 30 },
    ]);
    expect(byFill(r, "#00ff00")?.src).toBe(2);
    expect(byFill(r, "#0000ff")).toBeUndefined();
    expect(textOf(r, "gone")).toBeUndefined();
  });

  test("a text whose first line starts inside stays whole", () => {
    const r = layout(
      '<div style="width:100px;height:30px;overflow:hidden;background:#eeeeee"><p style="margin:0">one two three four</p></div>',
    );
    const t = texts(r)[0];
    expect(plain(t?.text)).toBe("one two three four");
    expect(t?.box.h).toBe(40);
  });

  test("a row that scrolls sideways cuts its pictures, the one cut filling what is left of it", () => {
    const r = layout(`<div style="display:flex;width:100px;overflow-x:auto">
      <img src="a.png" style="width:80px;height:40px;flex-shrink:0">
      <img src="b.png" style="width:80px;height:40px;flex-shrink:0">
      <img src="c.png" style="width:80px;height:40px;flex-shrink:0">
    </div>`);
    const images = r.pieces.filter((p) => p.kind === "image");
    expect(images.map((p) => [p.box, p.src, p.kind === "image" && p.fit])).toEqual([
      [{ x: 0, y: 0, w: 80, h: 40 }, 1, "cover"],
      [{ x: 80, y: 0, w: 20, h: 40 }, 2, "cover"],
    ]);
  });

  test("a rule is cut along its length; clips nest", () => {
    const r = layout('<div style="width:100px;overflow:hidden"><hr style="width:200px;margin:0"></div>');
    const line = r.pieces.find((p) => p.kind === "line");
    expect(line?.box).toEqual({ x: 0, y: 0, w: 100, h: 0 });
    expect(line?.src).toBe(1);
    const nested = layout(`<div style="width:100px;height:100px;overflow:hidden">
      <div style="width:300px;height:60px;overflow:hidden"><div style="width:400px;height:200px;background:#ff0000"></div></div>
    </div>`);
    expect(byFill(nested, "#ff0000")?.box).toEqual({ x: 0, y: 0, w: 100, h: 60 });
  });
});
