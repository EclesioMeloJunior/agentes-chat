import { describe, expect, test } from "bun:test";
import { headerCase } from "../src/lib/format";

describe("headerCase", () => {
  test("a first letter in lower case becomes a capital: a date some languages write in lower case", () => {
    expect(headerCase("segunda-feira, 12 de outubro")).toBe("Segunda-feira, 12 de outubro");
    expect(headerCase("ready")).toBe("Ready");
  });

  test("a path or a file's name stays as written", () => {
    expect(headerCase("src/auth")).toBe("src/auth");
    expect(headerCase("acme/shop")).toBe("acme/shop");
    expect(headerCase("refresh.ts changed")).toBe("refresh.ts changed");
  });

  test("a name that mixes cases stays as written", () => {
    expect(headerCase("iPhone and Mac")).toBe("iPhone and Mac");
    expect(headerCase("macOS")).toBe("macOS");
  });
});
