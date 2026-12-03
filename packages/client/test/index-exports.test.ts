import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as root from "../src";
import * as browser from "../src/browser";
import * as code from "../src/code";
import * as dashboards from "../src/dashboards";
import * as desktop from "../src/desktop";
import * as live from "../src/live";
import * as vaultHooks from "../src/vault/hooks";

const src = (file: string) => readFileSync(join(import.meta.dir, "../src", file), "utf8");

/** The types a module declares (`export type|interface X`), with those of the files it `export *`s, read from its source. */
function typesOf(file: string): string[] {
  const text = src(file);
  const types = [...text.matchAll(/^export\s+(?:interface|type)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1] as string);
  for (const m of text.matchAll(/^export \* from "(\.[^"]+)";/gm)) {
    const sub = join(dirname(file), m[1] as string);
    types.push(...typesOf(existsSync(join(import.meta.dir, "../src", `${sub}.ts`)) ? `${sub}.ts` : `${sub}/index.ts`));
  }
  return types;
}

test("the parts few screens open are re-exported by name, each of their values from the package's root", () => {
  const fromRoot = new Map(Object.entries(root));
  for (const part of [browser, code, dashboards, desktop, live, vaultHooks]) {
    for (const [name, value] of Object.entries(part)) expect([name, fromRoot.get(name)]).toEqual([name, value]);
  }
});

test("…and each of their types: a type added to one of them is added to the root's list too", () => {
  const index = src("index.ts");
  const files = [
    "browser/index.ts",
    "code/index.ts",
    "dashboards/index.ts",
    "desktop/index.ts",
    "live/index.ts",
    "vault/hooks.ts",
    "vault/types.ts",
  ];
  for (const file of files) {
    for (const name of typesOf(file))
      expect(index).toMatch(new RegExp(`[{ ,]type ${name}[,} ]|export type \\{[^}]*\\b${name}\\b`));
  }
  // Loaded whole at the first import: only what nearly every screen needs.
  for (const part of ["./browser", "./code", "./dashboards", "./desktop", "./live", "./vault/hooks", "./vault/types"]) {
    expect(index).not.toContain(`export * from "${part}";`);
  }
});
