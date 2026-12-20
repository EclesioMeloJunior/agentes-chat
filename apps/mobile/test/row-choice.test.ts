import { describe, expect, test } from "bun:test";
import { rowChoice } from "../src/ui/row-choice";

describe("a list row's mark and screen reader state agree", () => {
  test("both the on and off states show whether one or several items can be chosen", () => {
    for (const checked of [true, false]) {
      expect(rowChoice("android", checked, false)).toEqual({ role: "radio", state: { checked } });
      expect(rowChoice("android", checked, true)).toEqual({ role: "checkbox", state: { checked } });
      expect(rowChoice("ios", checked, true)).toEqual({ role: "button", state: { selected: checked } });
      expect(rowChoice("ios", checked, false)).toEqual({ role: "button", state: { selected: checked } });
    }
  });

  test("an ordinary row never turns into an unchecked option", () => {
    expect(rowChoice("android", undefined, true)).toBeNull();
    expect(rowChoice("ios", undefined, false)).toBeNull();
  });
});
