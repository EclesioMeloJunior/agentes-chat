import { expect, test } from "bun:test";
import { newName } from "../src/lib/format";

test("a rename saves only a name that is there and is not the one it has", () => {
  expect(newName("GitHub", "GitHub")).toBeNull();
  expect(newName("  GitHub ", "GitHub")).toBeNull();
  expect(newName("GitHub", " GitHub ")).toBeNull();
  expect(newName("   ", "GitHub")).toBeNull();
  expect(newName("", null)).toBeNull();
  expect(newName(" Acme GitHub ", "GitHub")).toBe("Acme GitHub");
  expect(newName("Work", undefined)).toBe("Work");
  expect(newName("github", "GitHub")).toBe("github");
});
