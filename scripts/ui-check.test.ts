import { expect, test } from "bun:test";
import { join } from "node:path";
import { check, tokensByPx } from "./ui-check";

const tokens = tokensByPx(
  ":root { --space-2: 8px; --space-4: 16px; --radius-lg: 14px; --text-sm: 13px; --control-h-md: 40px; }",
);
const said = (path: string, text: string) => check(path, text, tokens).map((f) => `${f.line} ${f.rule}`);

test("app CSS: raw spacing, sizes with a token, a hex colour and a kit class, each on its line", () => {
  const css = [
    ".page { padding: 16px var(--space-2); gap: 10px; }",
    "/* padding: 8px in a comment */",
    ".card {",
    "  border-radius: 14px;",
    "  font-size: 13px;",
    "  min-height: 40px;",
    "  width: 40px;",
    "  color: #1a2b3c;",
    "  margin: 0;",
    "}",
    ".page .ac-btn:hover { color: var(--ink); }",
    "@media (max-width: 640px) { .page { padding: var(--space-4); } }",
    "@media (min-height: 40px) { .page { color: var(--ink); } }",
  ].join("\n");
  expect(said("apps/web/src/pages/page.css", css)).toEqual([
    "1 spacing-raw",
    "1 spacing-offscale",
    "4 radius-raw",
    "5 type-raw",
    "6 control-height",
    "8 hex-colour",
    "11 kit-class",
  ]);
});

test("app TSX: a raw button, input or textarea and a hex colour; the kit's own and other folders are not checked", () => {
  const tsx = [
    'import { Button } from "@agenteschat/ui";',
    "// <button> in a comment",
    'export const A = () => <button type="button" style={{ color: "#fff" }} />;',
    "export const B = () => <input/>;",
    "export const C = () => <Button>Ok</Button>;",
    "export const D = () => <textarea rows={2} />;",
    'export const E = () => <><Upload accept="image/*" /><button type="button" /></>;',
    "/** A link to a section. */",
    'export const F = () => <a href="#feed">Feed</a>;',
  ].join("\n");
  expect(said("apps/web/src/components/A.tsx", tsx)).toEqual([
    "3 raw-control",
    "4 raw-control",
    "6 raw-control",
    "7 raw-control",
    "3 hex-colour",
  ]);
  expect(said("packages/ui/src/components/A.tsx", tsx)).toEqual([]);
  expect(said("apps/web/src/lib/a.ts", tsx)).toEqual([]);
});

test("the command always exits 0, and says nothing for a file outside apps/web/src", () => {
  const run = Bun.spawnSync(["bun", join(import.meta.dir, "ui-check.ts"), "README.md", "no/such/file.css"]);
  expect(run.exitCode).toBe(0);
  expect(run.stdout.toString()).toBe("");
});
