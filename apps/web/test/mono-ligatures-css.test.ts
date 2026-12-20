import { expect, test } from "bun:test";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../..");
const SHEETS = ["packages/ui/src", "apps/web/src", "apps/desktop/src"];

async function monoRules() {
  const rules: { at: string; selector: string; body: string }[] = [];
  for (const dir of SHEETS) {
    for await (const file of new Bun.Glob("**/*.css").scan({ cwd: join(ROOT, dir) })) {
      const css = (await Bun.file(join(ROOT, dir, file)).text()).replace(/\/\*[\s\S]*?\*\//g, "");
      for (const [, selector = "", body = ""] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (/(^|;)\s*font(-family)?\s*:[^;]*var\(--font-mono/.test(body) && !/Doto|--font-dot/.test(body)) {
          rules.push({ at: `${dir}/${file}`, selector: selector.trim(), body });
        }
      }
    }
  }
  return rules;
}

test("text in the code face draws every character as written: no rule setting it leaves ligatures on", async () => {
  const rules = await monoRules();
  expect(rules.length).toBeGreaterThan(40);
  // The `font` shorthand resets ligatures to normal, so even a <code> needs the line again in its own rule.
  const joined = rules
    .filter((r) => !/font-variant-ligatures:\s*none/.test(r.body))
    .map((r) => `${r.at} ${r.selector}`);
  expect(joined).toEqual([]);
});
