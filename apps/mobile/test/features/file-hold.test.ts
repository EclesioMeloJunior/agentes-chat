import { expect, test } from "bun:test";
import { fileHoldKeys } from "../../src/features/files/logic";

test("a file can be downloaded directly, independently of sending a copy or sharing access", () => {
  for (const kind of ["pdf", "audio", "live", "text", "other"]) {
    expect(fileHoldKeys(kind, true)).toEqual(["open", "download", "copy", "share", "drive"]);
    expect(fileHoldKeys(kind, false)).toEqual(["open", "download", "copy"]);
  }
});

test("pictures and videos can be saved separately to Files and Photos", () => {
  for (const kind of ["image", "video"]) {
    expect(fileHoldKeys(kind, true)).toEqual(["open", "download", "photos", "copy", "share", "drive"]);
    expect(fileHoldKeys(kind, false)).toEqual(["open", "download", "photos", "copy"]);
  }
});

test("a hold before details load still offers Download without assuming a Drive entry", () => {
  expect(fileHoldKeys(null, true)).toEqual(["open", "download"]);
  expect(fileHoldKeys(null, false)).toEqual(["open", "download"]);
});
