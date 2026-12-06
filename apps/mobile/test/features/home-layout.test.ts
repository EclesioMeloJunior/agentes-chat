import { describe, expect, test } from "bun:test";
import {
  DEFAULT_LAYOUT,
  HOME_PARTS,
  isDefaultLayout,
  movePart,
  parseLayout,
  serializeLayout,
  setShown,
  shows,
} from "../../src/features/chats/home-layout";

describe("Conversas as the person arranged it (Você › Personalizar Conversas)", () => {
  test("nothing remembered, or anything unreadable, is the default: every part, in its order, with the field", () => {
    for (const raw of [null, "", "nope", "[]", "42"]) expect(parseLayout(raw)).toEqual(DEFAULT_LAYOUT);
    expect(DEFAULT_LAYOUT.order).toEqual([...HOME_PARTS]);
    expect(serializeLayout(DEFAULT_LAYOUT)).toBeNull();
  });

  test("hiding a part, and showing it again, comes back to the default; Recentes can't be hidden", () => {
    const off = setShown(DEFAULT_LAYOUT, "widgets", false);
    expect(shows(off, "widgets")).toBe(false);
    expect(shows(off, "recent")).toBe(true);
    expect(isDefaultLayout(off)).toBe(false);
    expect(parseLayout(serializeLayout(off))).toEqual(off);
    expect(isDefaultLayout(setShown(off, "widgets", true))).toBe(true);
    // Hiding twice keeps one entry.
    expect(setShown(off, "widgets", false).hidden).toEqual(["widgets"]);
    expect(parseLayout(JSON.stringify({ hidden: ["recent", "pinned"] })).hidden).toEqual(["pinned"]);
  });

  test("a part moves to its new place; a move out of range changes nothing", () => {
    const moved = movePart(DEFAULT_LAYOUT, 2, 0);
    expect(moved.order).toEqual(["pinned", "continue", "widgets", "recent"]);
    expect(movePart(moved, 0, 2).order).toEqual(["continue", "widgets", "pinned", "recent"]);
    expect(movePart(DEFAULT_LAYOUT, 9, 0)).toBe(DEFAULT_LAYOUT);
    expect(movePart(DEFAULT_LAYOUT, 0, 9)).toBe(DEFAULT_LAYOUT);
  });

  test("the field turned off is remembered", () => {
    const layout = { ...DEFAULT_LAYOUT, field: false };
    expect(parseLayout(serializeLayout(layout))).toEqual(layout);
  });

  test("a part the remembered order lacks takes its default place; unknown and repeated names are dropped", () => {
    expect(parseLayout(JSON.stringify({ order: ["recent", "pinned"] })).order).toEqual([
      "continue",
      "widgets",
      "recent",
      "pinned",
    ]);
    expect(parseLayout(JSON.stringify({ order: ["pinned", "x", "pinned", "recent"] })).order).toEqual([
      "continue",
      "widgets",
      "pinned",
      "recent",
    ]);
  });
});
