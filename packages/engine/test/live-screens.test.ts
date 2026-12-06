import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type {
  PageElement,
  PageLayout,
  PageLayoutRequest,
  PageNode,
  PageSnapshot,
} from "@agenteschat/adapters/page-layout";
import { schema } from "@agenteschat/db";
import { moveShapes, readCanvasGroups, readShapes, updateShape } from "@agenteschat/live/canvas";
import { richText } from "@agenteschat/live/rich";
import type { Element as XmlElement } from "@xmldom/xmldom";
import type * as Y from "yjs";
import {
  createLiveFileToolSource,
  insertMessage,
  type LiveDocs,
  type ToolContext,
  type ToolOutput,
  type ToolSource,
} from "../src";
import { ValidationError } from "../src/errors";
import { browserLayout } from "../src/live/layout/browser";
import { elementOrder, markupRoot } from "../src/live/layout/html";
import type { ScreenRenderer } from "../src/live/screen-renderer";
import { absorbEdits, applySourceEdits, pageBackgroundOf, pointPicturesAtAssets } from "../src/live/screens";
import { type Fixture, setup } from "./fixtures";
import { liveDocsFor } from "./live-fixtures";

/**
 * Screens on a canvas (ADR 0276): `add_html` asks the agent's browser for the layout (a toy one here) and keeps the
 * markup on the screen's group; `edit_html` lays it out again in its place with what people changed written in;
 * `capture_page` puts the agent's tab on; without a browser the server lays it out and says why.
 */

let f: Fixture;
let docs: LiveDocs;
let source: ToolSource | null = null;
const lazy: ToolSource = { name: "live-files", tools: async (ctx) => (source ? source.tools(ctx) : []) };

/**
 * A browser for tests: each element one row 40 tall (in document order), a box for one with an inline background or
 * the class `card`, a text for its own words (its inline `color`); the page's background #fafafa.
 */
function toyBrowser(request: PageLayoutRequest): PageLayout {
  const root = markupRoot(request.html);
  const order = elementOrder(root);
  const elements: PageElement[] = [];
  const nodes: PageNode[] = [];
  for (const [el, i] of order) {
    const parentEl = el.parentNode as XmlElement | null;
    const parent = parentEl && order.has(parentEl) ? (order.get(parentEl) as number) : -1;
    const tag = String(el.nodeName).toLowerCase();
    const name = el.getAttribute("id") || el.getAttribute("data-name") || undefined;
    elements[i] = { parent, tag, ...(name ? { name } : {}) };
    if (tag === "style") continue;
    const style = el.getAttribute("style") ?? "";
    const bg = /background(?:-color)?:\s*(#[0-9a-f]{6})/i.exec(style)?.[1];
    const y = i * 40;
    if (bg || /\bcard\b/.test(el.getAttribute("class") ?? "")) {
      nodes.push({ kind: "box", el: i, box: { x: 0, y, w: request.width, h: 36 }, fill: bg ?? "#f2f4f7" });
    }
    let own = "";
    for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) own += c.nodeValue ?? "";
    own = own.trim();
    if (own) {
      const color = /(?:^|;)\s*color:\s*(#[0-9a-f]{6})/i.exec(style)?.[1] ?? request.base.color;
      nodes.push({
        kind: "text",
        el: i,
        box: { x: 8, y: y + 8, w: 200, h: 20 },
        runs: [{ text: own }],
        family: request.base.family,
        size: 16,
        weight: tag === "b" ? 700 : 400,
        color,
        align: "left",
        lineHeight: 20,
        lines: 1,
      });
    }
  }
  return {
    width: request.width,
    height: Math.max(request.height ?? 0, order.size * 40),
    background: "#fafafa",
    source: request.html,
    elements,
    nodes,
    notes: [],
  };
}

const requests: PageLayoutRequest[] = [];
let browser: "on" | "offline" | "none" = "on";
const snapshot: PageSnapshot = {
  html: '<div data-name="Pricing"><h1>Plans</h1><p class="card">Team</p></div>',
  width: 1280,
  height: 800,
  url: "https://example.com/pricing",
  title: "Pricing",
  notes: ["a style sheet from another site couldn't be read"],
};
const renderer: ScreenRenderer = {
  async layout(_ctx, request) {
    requests.push(request);
    if (browser === "offline") return { layout: null, why: "the computer is offline" };
    return { layout: toyBrowser(request) };
  },
  async snapshot() {
    if (browser !== "on") throw new ValidationError("Your browser isn't open");
    return snapshot;
  },
};

const HOME =
  '<style>.card{border-radius:8px}</style><div data-name="Home"><h1 style="color: #112233">Inbox</h1><div class="card">Ana <b>3</b></div></div>';

beforeEach(async () => {
  f = await setup({ toolSources: [lazy] });
  docs = liveDocsFor(f, "a");
  requests.length = 0;
  browser = "on";
  source = createLiveFileToolSource({ artifacts: f.artifactDeps, live: docs, screens: renderer });
});
afterEach(async () => {
  source = null;
  await docs.stop();
  await f.close();
});

async function runFor() {
  const msg = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: f.general.id,
    author: { type: "person", userId: f.owner.id },
    body: "@dev do it",
  });
  const [run] = await f.db
    .insert(schema.agentRuns)
    .values({
      orgId: f.org.id,
      agentId: f.agent.id,
      channelId: f.general.id,
      threadRootId: msg.id,
      triggerMessageId: msg.id,
      trigger: "mention",
      hop: 1,
      status: "running",
    })
    .returning();
  if (!run) throw new Error("no run");
  return run;
}

type Run = Awaited<ReturnType<typeof runFor>>;

const ctxOf = (run: Run): ToolContext => ({
  db: f.db,
  orgId: f.org.id,
  agentId: f.agent.id,
  runId: run.id,
  channelId: run.channelId,
  threadRootId: run.threadRootId,
  triggerMessageId: run.triggerMessageId,
});

async function call(run: Run, name: string, input: Record<string, unknown>): Promise<ToolOutput> {
  const r = await f.tools?.invoke(ctxOf(run), { toolUseId: `tu_${crypto.randomUUID()}`, name, input });
  if (r?.type !== "result") throw new Error(`expected a result, got ${r?.type}`);
  return r.output;
}

async function ok(run: Run, name: string, input: Record<string, unknown>) {
  const out = await call(run, name, input);
  if (out.isError) throw new Error(`${name} failed: ${out.content}`);
  return out;
}

async function headOf<T>(fileId: string, read: (doc: Y.Doc) => T): Promise<T> {
  const { doc } = await docs.read(f.org.id, fileId);
  try {
    return read(doc);
  } finally {
    doc.destroy();
  }
}

async function canvasFor(run: Run) {
  const out = await ok(run, "create_canvas", { title: "Screens" });
  const artifact = out.data?.artifact as { id: string } | undefined;
  if (!artifact) throw new Error("no canvas");
  return artifact.id;
}

const texts = (doc: Y.Doc) => readShapes(doc).flatMap((s) => (s.type === "text" && s.text ? [richText(s.text)] : []));
const screenGroup = (doc: Y.Doc) => readCanvasGroups(doc).find((g) => g.screen);

describe("add_html on a canvas", () => {
  test("is a screen the agent's browser laid out, its pieces naming their elements, the page first", async () => {
    const run = await runFor();
    const board = await canvasFor(run);
    const out = await ok(run, "edit_canvas", {
      file: board,
      ops: [{ op: "add_html", html: HOME, x: 100, y: 40, w: 390, h: 844 }],
    });
    expect(out.content).toContain("laid out by your browser");
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ width: 390, height: 844, base: { family: "Source Sans 3", size: 16 } });
    await headOf(board, (doc) => {
      const group = screenGroup(doc);
      expect(group?.name).toBe("Home");
      expect(group?.screen).toMatchObject({ x: 100, y: 40, w: 390, h: 844, engine: "browser" });
      const shapes = readShapes(doc);
      const page = shapes.find((s) => s.src?.el === -1);
      expect(page).toMatchObject({ x: 100, y: 40, w: 390, fill: "#fafafa", radius: 0 });
      const title = shapes.find((s) => s.type === "text" && s.text && richText(s.text) === "Inbox");
      expect(title?.src).toMatchObject({ el: 2, color: "#112233" });
      expect(title?.src?.t).toMatch(/^[0-9a-f]{8}$/);
      expect(texts(doc)).toEqual(expect.arrayContaining(["Inbox", "Ana", "3"]));
    });
  });

  test("a read shows the screen as one line, and its markup on asking", async () => {
    const run = await runFor();
    const board = await canvasFor(run);
    await ok(run, "edit_canvas", { file: board, ops: [{ op: "add_html", html: HOME, w: 390 }] });
    const read = await ok(run, "read_canvas", { file: board });
    expect(read.content).toMatch(/screen \[[^\]]+\] "Home" \(.*\), \d+ pieces, laid out by your browser, source 1 KB/);
    expect(read.content).not.toContain("Inbox");
    const markup = await ok(run, "read_canvas", { file: board, screen: "Home" });
    expect(markup.content).toContain('<h1 style="color: #112233">Inbox</h1>');
    expect(markup.content).toContain("edit_html");
  });

  test("without a browser the server lays it out, and says why when the browser couldn't", async () => {
    const run = await runFor();
    const board = await canvasFor(run);
    browser = "offline";
    const out = await ok(run, "edit_canvas", { file: board, ops: [{ op: "add_html", html: HOME, w: 390 }] });
    expect(out.content).toContain("laid out by the server (your browser couldn't: the computer is offline)");
    await headOf(board, (doc) => {
      expect(screenGroup(doc)?.screen?.engine).toBe("server");
      expect(texts(doc).join(" ")).toContain("Inbox");
      expect(readShapes(doc).every((s) => s.src !== undefined)).toBe(true);
    });
    source = createLiveFileToolSource({ artifacts: f.artifactDeps, live: docs });
    const quiet = await ok(run, "edit_canvas", { file: board, ops: [{ op: "add_html", html: HOME, w: 390 }] });
    expect(quiet.content).toContain("laid out by the server:");
  });
});

describe("edit_html", () => {
  test("lays the screen out again in its place, with what people changed on it kept", async () => {
    const run = await runFor();
    const board = await canvasFor(run);
    await ok(run, "edit_canvas", { file: board, ops: [{ op: "add_html", html: HOME, x: 100, y: 40, w: 390 }] });
    const before = await headOf(board, (doc) => screenGroup(doc));
    // A person retitles the screen and recolors its card, as the canvas lets them.
    await docs.edit(f.org.id, board, { kind: "system", userId: f.owner.id }, (doc) => {
      const shapes = readShapes(doc);
      const title = shapes.find((s) => s.type === "text" && s.text && richText(s.text) === "Inbox");
      const card = shapes.find((s) => s.type === "shape" && s.fill === "#f2f4f7");
      if (!title || !card) throw new Error("pieces missing");
      updateShape(doc, title.id, { text: "Messages" }, null);
      updateShape(doc, card.id, { fill: "#ffe7a3" }, null);
    });
    expect((await headOf(board, (doc) => screenGroup(doc)))?.screen).toBeDefined();

    const out = await ok(run, "edit_canvas", {
      file: board,
      ops: [{ op: "edit_html", group: "Home", edits: [{ find: "Ana", replace: "Bia" }] }],
    });
    expect(out.content).toContain("2 changes people made on it kept");
    await headOf(board, (doc) => {
      const group = screenGroup(doc);
      expect(group?.id).toBe(before?.id as string);
      expect(group?.screen).toMatchObject({ x: 100, y: 40, w: 390 });
      expect(group?.screen?.source).not.toBe(before?.screen?.source as string);
      expect(texts(doc)).toEqual(expect.arrayContaining(["Messages", "Bia", "3"]));
      expect(texts(doc)).not.toContain("Inbox");
      expect(readShapes(doc).some((s) => s.type === "shape" && s.fill === "#ffe7a3")).toBe(true);
    });
    const markup = await ok(run, "read_canvas", { file: board, screen: "Home" });
    expect(markup.content).toContain("Messages");
    expect(markup.content).toContain("background: #ffe7a3");
  });

  test("a find that isn't there once is refused, and nothing changes", async () => {
    const run = await runFor();
    const board = await canvasFor(run);
    await ok(run, "edit_canvas", { file: board, ops: [{ op: "add_html", html: HOME, w: 390 }] });
    const missing = await call(run, "edit_canvas", {
      file: board,
      ops: [{ op: "edit_html", group: "Home", edits: [{ find: "Nobody", replace: "x" }] }],
    });
    expect(missing.isError).toBe(true);
    expect(missing.content).toContain("isn't in the screen's source");
    const twice = await call(run, "edit_canvas", {
      file: board,
      ops: [{ op: "edit_html", group: "Home", edits: [{ find: "div", replace: "section" }] }],
    });
    expect(twice.content).toMatch(/is in the source \d+ times/);
  });

  test("two edits of one screen in a batch: the second starts from the first", async () => {
    const run = await runFor();
    const board = await canvasFor(run);
    await ok(run, "edit_canvas", { file: board, ops: [{ op: "add_html", html: HOME, w: 390 }] });
    await ok(run, "edit_canvas", {
      file: board,
      ops: [
        { op: "edit_html", group: "Home", edits: [{ find: "Ana", replace: "Bia" }] },
        { op: "edit_html", group: "Home", edits: [{ find: "Bia", replace: "Caio" }] },
      ],
    });
    await headOf(board, (doc) => expect(texts(doc)).toEqual(expect.arrayContaining(["Caio"])));
  });

  test("a screen a person rearranged by hand is a screen no more: the call says so", async () => {
    const run = await runFor();
    const board = await canvasFor(run);
    await ok(run, "edit_canvas", { file: board, ops: [{ op: "add_html", html: HOME, w: 390 }] });
    await docs.edit(f.org.id, board, { kind: "system", userId: f.owner.id }, (doc) => {
      const card = readShapes(doc).find((s) => s.type === "shape" && s.fill === "#f2f4f7");
      if (card) moveShapes(doc, [card.id], 0, 25, null);
    });
    const out = await call(run, "edit_canvas", {
      file: board,
      ops: [{ op: "edit_html", group: "Home", edits: [{ find: "Ana", replace: "Bia" }] }],
    });
    expect(out.isError).toBe(true);
    expect(out.content).toContain("isn't a screen");
  });
});

describe("capture_page", () => {
  test("puts the agent's tab on as a screen, named by its title, at the tab's size", async () => {
    const run = await runFor();
    const board = await canvasFor(run);
    const out = await ok(run, "edit_canvas", { file: board, ops: [{ op: "capture_page", x: 0, y: 0 }] });
    expect(out.content).toContain("captured https://example.com/pricing");
    expect(out.content).toContain("a style sheet from another site couldn't be read");
    expect(requests[0]).toMatchObject({ width: 1280, height: 800 });
    await headOf(board, (doc) => {
      expect(screenGroup(doc)?.name).toBe("Pricing");
      expect(texts(doc)).toEqual(expect.arrayContaining(["Plans", "Team"]));
    });
  });

  test("needs the agent's own browser", async () => {
    const run = await runFor();
    const board = await canvasFor(run);
    source = createLiveFileToolSource({ artifacts: f.artifactDeps, live: docs });
    const out = await call(run, "edit_canvas", { file: board, ops: [{ op: "capture_page" }] });
    expect(out.isError).toBe(true);
    expect(out.content).toContain("needs your own browser");
  });
});

describe("a screen's source", () => {
  const shape = (over: Record<string, unknown>) =>
    ({ id: "s", type: "text", x: 0, y: 0, w: 10, h: 10, z: "a", ...over }) as never;

  test("people's words go into their element, keeping its marks where the change is", () => {
    const src = '<p class="x">Hello <b>big</b> world</p>';
    const t = (text: string) => [{ runs: [{ text }] }];
    const out = absorbEdits(src, [shape({ text: t("Hello big planet"), src: { el: 0, t: "00000000" } })]);
    expect(out).toMatchObject({ written: 1, lost: [] });
    expect(out.source).toBe('<p class="x">Hello <b>big</b> planet</p>');
    const inside = absorbEdits(src, [shape({ text: t("Hello huge world"), src: { el: 0, t: "00000000" } })]);
    expect(inside.source).toBe('<p class="x">Hello <b>huge</b> world</p>');
  });

  test("fills, borders, text colors and the page's background as CSS; nothing changed, nothing rewritten", () => {
    const src =
      '<div style="padding: 4px; background-image: url(data:image/png;base64,AAAA)"><span>Hi</span></div><hr>';
    const out = absorbEdits(src, [
      shape({
        type: "shape",
        fill: "#ff0000",
        stroke: "#00ff00",
        strokeWidth: 2,
        src: { el: 0, fill: "#ffffff", stroke: "none" },
      }),
      shape({ type: "arrow", stroke: "#0000ff", src: { el: 2, stroke: "#cccccc" } }),
      shape({ style: { color: "#123456" }, src: { el: 1, color: "#000000" } }),
      shape({ type: "shape", fill: "#eeeeee", src: { el: -1, fill: "none", stroke: "none" } }),
    ]);
    expect(out.written).toBe(4);
    expect(out.source).toContain('style="padding: 4px; background: #ff0000; border: 2px solid #00ff00"');
    expect(out.source).toContain('<span style="color: #123456">Hi</span>');
    expect(out.source).toContain('<hr style="border-color: #0000ff">');
    expect(out.source).toContain("<style>html, body { background: #eeeeee; }</style>");
    expect(pageBackgroundOf(out.source)).toBe("#eeeeee");
    expect(absorbEdits(src, [shape({ type: "shape", fill: "#ffffff", src: { el: 0, fill: "#ffffff" } })]).source).toBe(
      src,
    );
  });

  test("a text of several paragraphs goes back paragraph by paragraph into its blocks", () => {
    const src = "<ul>\n  <li>One</li>\n  <li>Two</li>\n</ul>";
    const out = absorbEdits(src, [
      shape({ text: [{ runs: [{ text: "One" }] }, { runs: [{ text: "Deux" }] }], src: { el: 0, t: "00000000" } }),
    ]);
    expect(out).toMatchObject({ written: 1, lost: [] });
    expect(out.source).toBe("<ul>\n  <li>One</li>\n  <li>Deux</li>\n</ul>");
  });

  test("words it can't place are named", () => {
    const out = absorbEdits("<div><p>One</p><p>Two</p></div>", [
      shape({ text: [{ runs: [{ text: "Three" }] }], src: { el: 0, t: "00000000" } }),
    ]);
    expect(out.lost[0]).toContain("Three");
  });

  test("exact replacements, each found once", () => {
    expect(applySourceEdits("<b>a</b><i>b</i>", [{ find: "<i>b</i>", replace: "<i>c</i>" }])).toBe("<b>a</b><i>c</i>");
    expect(() => applySourceEdits("<b>a</b><b>a</b>", [{ find: "<b>a</b>", replace: "" }])).toThrow(/2 times/);
  });

  test("pictures point at the file's copies, only their src changing", () => {
    const html = `<img alt="x" src="https://example.com/a.png?x=1&amp;y=2"><img src='file:abc'>`;
    const out = pointPicturesAtAssets(html, new Map([["https://example.com/a.png?x=1&y=2", "1111"]]));
    expect(out).toBe(`<img alt="x" src="asset:1111"><img src='file:abc'>`);
  });
});

describe("a browser's layout as pieces", () => {
  test("texts keep their lines and marks, boxes their looks, and groups follow the markup", () => {
    const page: PageLayout = {
      width: 390,
      height: 200,
      source: '<div id="row"><p>Long <b>name</b></p><span>9</span></div>',
      elements: [
        { parent: -1, tag: "div", name: "row" },
        { parent: 0, tag: "p" },
        { parent: 1, tag: "b" },
        { parent: 0, tag: "span" },
      ],
      nodes: [
        { kind: "box", el: 0, box: { x: 0, y: 0, w: 390, h: 60 }, fill: "#ffffff", radius: 12, opacity: 0.5 },
        {
          kind: "text",
          el: 1,
          box: { x: 10, y: 10, w: 100, h: 40 },
          runs: [{ text: "Long\n" }, { text: "name…", weight: 700, tracking: 1.6 }],
          family: "Inter",
          size: 16,
          weight: 400,
          color: "#000000",
          align: "left",
          lineHeight: 20,
          lines: 2,
        },
        { kind: "line", el: 0, box: { x: 0, y: 60, w: 390, h: 0 }, color: "#e0e0e0", width: 1, style: "solid" },
        { kind: "svg", el: 3, box: { x: 360, y: 20, w: 20, h: 20 }, svg: '<svg viewBox="0 0 20 20"></svg>' },
      ],
      notes: [],
    };
    const { layout, pictures } = browserLayout(page, { fontNamed: (f) => (f === "Inter" ? "inter" : null) });
    const [box, text, line, svg] = layout.pieces;
    expect(box).toMatchObject({ kind: "box", src: 0, fill: "#ffffff80", radius: 12 });
    expect(text?.kind === "text" && text.style).toMatchObject({
      font: "inter",
      size: 16,
      weight: 400,
      lineHeight: 1.25,
    });
    expect(text?.kind === "text" && text.text[0]?.runs).toEqual([
      { text: "Long\n" },
      { text: "name…", weight: 700, tracking: 100 },
    ]);
    expect(text?.box.w).toBeGreaterThan(100);
    expect(line).toMatchObject({ kind: "line", stroke: "#e0e0e0", src: 0 });
    expect(svg).toMatchObject({ kind: "image", picture: "b0", src: 3 });
    expect(pictures).toEqual([{ kind: "svg", svg: '<svg viewBox="0 0 20 20"></svg>', key: "b0" }]);
    expect(layout.groups).toEqual([{ id: expect.any(String), name: "row" }]);
    expect(layout.pieces.every((p) => p.group === layout.groups[0]?.id)).toBe(true);
  });
});
