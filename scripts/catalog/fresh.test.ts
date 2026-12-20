import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { forgetStorage } from "../../apps/web/stories/fresh";

const root = join(import.meta.dir, "../..");

function area(entries: Record<string, string>) {
  const kept = new Map(Object.entries(entries));
  return {
    kept,
    storage: {
      get length() {
        return kept.size;
      },
      key: (i: number) => [...kept.keys()][i] ?? null,
      removeItem: (key: string) => kept.delete(key),
    } as unknown as Storage,
  };
}

test("a story's page starts with what a fresh browser keeps: nothing of the app's, Storybook's own keys", () => {
  const local = area({ "agentes.sidebar.collapsed": "1", "agentes.theme": "dark", "@storybook/manager/store": "{}" });
  const session = area({ "agentes.forgot": "1", "storybook-channel": "x" });
  forgetStorage([local.storage, session.storage]);
  expect([...local.kept.keys()]).toEqual(["@storybook/manager/store"]);
  expect([...session.kept.keys()]).toEqual(["storybook-channel"]);
});

test("the preview forgets it as it loads, before any story's file (and the app's modules) loads", () => {
  const preview = readFileSync(join(root, "tools/catalog/.storybook/preview.tsx"), "utf8");
  // At the top level: a loader or a decorator runs after the story's file has loaded the app.
  expect(preview).toMatch(/^forgetStorage\(\);$/m);
});
