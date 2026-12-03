import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = (path: string) => readFileSync(join(import.meta.dir, "../../src", path), "utf8");

describe("the composer says which named agents won't answer, from the first draw", () => {
  test("the words reach onText from an effect on them, so a draft put back on opening counts too", () => {
    const composer = src("ui/Composer.tsx");
    expect(composer).toContain("useEffect(() => onText?.(text), [text, onText]);");
    expect(composer.match(/onText\?\.\(/g)).toHaveLength(1);
  });
});
