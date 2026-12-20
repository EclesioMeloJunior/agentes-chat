import { expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";
import { builtCss, declarations } from "./built-css";

const ROOT = join(import.meta.dir, "../../..");

test("the built stylesheet keeps a tip on the floating layer, fixed to the window, a word too long for it broken inside", async () => {
  const built = await builtCss();
  const tip = declarations(built, ".ac-tip");
  for (const kept of [
    ["position", "fixed"],
    ["z-index", "var(--z-floating)"],
    ["max-width", "calc(100vw - 24px)"],
    ["overflow-wrap", "anywhere"],
  ] as const)
    expect(tip).toContainEqual(kept);
  // The pointer may rest on a tip to click a link in it; a `title`'s tooltip holds only words and lets clicks through.
  expect(tip).not.toContainEqual(["pointer-events", "none"]);
  expect(declarations(built, ".ac-tip--title")).toContainEqual(["pointer-events", "none"]);
});

test("no rule sets translate, rotate or scale beside transform: the build's minifier drops or merges them", async () => {
  const pairs: string[] = [];
  for (const dir of ["apps/web/src", "packages/ui/src", "apps/desktop/src"])
    for await (const file of new Glob("**/*.css").scan(join(ROOT, dir))) {
      const css = await Bun.file(join(ROOT, dir, file)).text();
      for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const props = [...(m[2] ?? "").matchAll(/(?:^|;)\s*([a-z-]+)\s*:/g)].map((p) => p[1]);
        if (props.includes("transform") && props.some((p) => p === "translate" || p === "rotate" || p === "scale"))
          pairs.push(`${dir}/${file}: ${(m[1] ?? "").trim()}`);
      }
    }
  expect(pairs).toEqual([]);
});
