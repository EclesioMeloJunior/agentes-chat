import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import {
  addShape,
  deleteShapes,
  initCanvas,
  moveShapes,
  putShapeGroups,
  readCanvasGroups,
  readShapeById,
  readShapes,
  resizeShape,
  setScreen,
  updateShape,
} from "../src/canvas";
import { SYSTEM } from "../src/origins";

/**
 * Screens on a canvas (ADR 0276 §2, §5): a group that keeps its markup. What its markup takes back (words, fills,
 * border and text colors) keeps it; anything else done to a piece inside it ends it, kept as plain groups. Moving it
 * whole keeps it and carries its corner.
 */

function screenCanvas() {
  const doc = new Y.Doc();
  initCanvas(doc, SYSTEM);
  putShapeGroups(
    doc,
    [
      { id: "scr", name: "Home" },
      { id: "row", parent: "scr" },
    ],
    SYSTEM,
  );
  const page = addShape(
    doc,
    {
      type: "shape",
      kind: "rect",
      x: 100,
      y: 50,
      w: 390,
      h: 800,
      fill: "#ffffff",
      group: "scr",
      src: { el: -1, fill: "#ffffff", stroke: "none" },
    },
    SYSTEM,
  );
  const card = addShape(
    doc,
    {
      type: "shape",
      kind: "rect",
      x: 116,
      y: 80,
      w: 358,
      h: 64,
      fill: "#f2f4f7",
      group: "row",
      src: { el: 3, fill: "#f2f4f7", stroke: "none" },
    },
    SYSTEM,
  );
  const title = addShape(
    doc,
    {
      type: "text",
      x: 130,
      y: 90,
      w: 200,
      h: 24,
      text: "Inbox",
      group: "row",
      style: { size: 16, color: "#0e1a2b" },
      src: { el: 4, t: "abc123", color: "#0e1a2b" },
    },
    SYSTEM,
  );
  const outside = addShape(doc, { type: "note", x: 900, y: 50, text: "a note" }, SYSTEM);
  setScreen(
    doc,
    "scr",
    { source: "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f", x: 100, y: 50, w: 390, engine: "browser" },
    SYSTEM,
  );
  return { doc, page, card, title, outside };
}

const screenOf = (doc: Y.Doc) => readCanvasGroups(doc).find((g) => g.id === "scr")?.screen;

describe("a screen's group", () => {
  test("keeps its markup's id, size, corner and who laid it out; refuses what isn't one", () => {
    const { doc } = screenCanvas();
    expect(screenOf(doc)).toEqual({
      source: "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f",
      x: 100,
      y: 50,
      w: 390,
      engine: "browser",
    });
    expect(() =>
      setScreen(doc, "scr", { source: "not an id", x: 0, y: 0, w: 390, engine: "browser" }, SYSTEM),
    ).toThrow();
    setScreen(doc, "scr", null, SYSTEM);
    expect(screenOf(doc)).toBeUndefined();
    expect(readCanvasGroups(doc).find((g) => g.id === "scr")?.name).toBe("Home");
  });

  test("a piece's src keeps its element and what was placed: no element refuses it, a bad record is left out", () => {
    const { doc, title } = screenCanvas();
    expect(readShapeById(doc, title)?.src).toEqual({ el: 4, t: "abc123", color: "#0e1a2b" });
    expect(() =>
      addShape(doc, { type: "text", x: 0, y: 0, text: "x", src: { el: 2.5, t: "zz" } as never }, SYSTEM),
    ).toThrow("Bad src");
    const partly = addShape(
      doc,
      { type: "text", x: 0, y: 0, text: "x", src: { el: 7, t: "NOT HEX", color: "red" } as never },
      SYSTEM,
    );
    expect(readShapeById(doc, partly)?.src).toEqual({ el: 7 });
  });
});

describe("what keeps a screen", () => {
  test("its words, fills, border and text colors, and its stacking", () => {
    const { doc, card, title } = screenCanvas();
    updateShape(doc, title, { text: "Inbox (3)" }, SYSTEM);
    updateShape(doc, card, { fill: "#ffe7a3", stroke: "#cc8800" }, SYSTEM);
    updateShape(doc, title, { style: { size: 16, color: "#e5484d" } }, SYSTEM);
    expect(screenOf(doc)).toBeDefined();
  });

  test("moving it whole carries its corner with it", () => {
    const { doc, page, card, title } = screenCanvas();
    moveShapes(doc, [page, card, title], 40, -20, SYSTEM);
    expect(screenOf(doc)).toMatchObject({ x: 140, y: 30 });
    expect(readShapeById(doc, card)).toMatchObject({ x: 156, y: 60 });
  });

  test("deleting it whole takes its group with it", () => {
    const { doc, page, card, title } = screenCanvas();
    deleteShapes(doc, [page, card, title], SYSTEM);
    expect(readCanvasGroups(doc).find((g) => g.id === "scr")).toBeUndefined();
  });

  test("what is outside it changes nothing", () => {
    const { doc, outside } = screenCanvas();
    moveShapes(doc, [outside], 10, 10, SYSTEM);
    resizeShape(doc, outside, { x: 910, y: 60, w: 300, h: 300 }, SYSTEM);
    deleteShapes(doc, [outside], SYSTEM);
    expect(screenOf(doc)).toBeDefined();
  });
});

describe("what ends a screen (its groups stay)", () => {
  const ends = (edit: (s: ReturnType<typeof screenCanvas>) => void) => {
    const s = screenCanvas();
    edit(s);
    expect(screenOf(s.doc)).toBeUndefined();
    expect(readCanvasGroups(s.doc).map((g) => g.id)).toEqual(expect.arrayContaining(["scr"]));
  };

  test("moving a piece inside it", () => ends(({ doc, card }) => moveShapes(doc, [card], 0, 30, SYSTEM)));
  test("resizing a piece", () =>
    ends(({ doc, card }) => resizeShape(doc, card, { x: 116, y: 80, w: 300, h: 64 }, SYSTEM)));
  test("deleting one piece", () => ends(({ doc, title }) => deleteShapes(doc, [title], SYSTEM)));
  test("a text's size", () =>
    ends(({ doc, title }) => updateShape(doc, title, { style: { size: 22, color: "#0e1a2b" } }, SYSTEM)));
  test("a piece's corners", () => ends(({ doc, card }) => updateShape(doc, card, { radius: 12 }, SYSTEM)));
  test("a piece added into it", () =>
    ends(({ doc }) => addShape(doc, { type: "note", x: 120, y: 200, text: "new", group: "row" }, SYSTEM)));
  test("a piece moved out of its group", () =>
    ends(({ doc, title }) => updateShape(doc, title, { group: null }, SYSTEM)));
  test("a piece of something else joining it", () =>
    ends(({ doc, outside }) => updateShape(doc, outside, { group: "row" }, SYSTEM)));

  test("the rest of the canvas keeps its own screen", () => {
    const s = screenCanvas();
    putShapeGroups(s.doc, [{ id: "other" }], SYSTEM);
    updateShape(s.doc, s.outside, { group: "other" }, SYSTEM);
    setScreen(
      s.doc,
      "other",
      { source: "7f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f", x: 900, y: 50, w: 400, engine: "server" },
      SYSTEM,
    );
    moveShapes(s.doc, [s.card], 0, 30, SYSTEM);
    expect(screenOf(s.doc)).toBeUndefined();
    expect(readCanvasGroups(s.doc).find((g) => g.id === "other")?.screen).toBeDefined();
    expect(readShapes(s.doc)).toHaveLength(4);
  });
});
