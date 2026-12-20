import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STRINGS } from "@agenteschat/i18n";
import { LOCALE_CODES } from "@agenteschat/i18n/locale";
import { Glob } from "bun";

/**
 * Approvals asked from an outside chat surface are decided there, with nothing typed on a page of ours (ADR 0226).
 * Nothing a person reads about the surface, and no code of it, may bring a PIN back unnoticed.
 */

const ROOT = join(import.meta.dir, "../../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** The word as each language wrote it. */
const SAID = /\bPINs?\b|pincode|ПИН/i;

test("no language's strings about the surface say PIN: the apps', the emails'", () => {
  for (const code of LOCALE_CODES) {
    const strings = STRINGS[code] as { surface?: unknown; errors?: { surface?: unknown } };
    const app = JSON.stringify([strings.surface ?? null, strings.errors?.surface ?? null]);
    expect([code, "app", SAID.exec(app)?.[0] ?? null]).toEqual([code, "app", null]);
    // The emails' words are functions: read as written, from `surface: {` to the block's end.
    const words = read(`packages/engine/src/email/words/${code}.ts`);
    const from = words.indexOf("\n  surface: {");
    const block = words.slice(from, words.indexOf("\n  },", from));
    expect(from).toBeGreaterThan(0);
    expect([code, "email", SAID.exec(block)?.[0] ?? null]).toEqual([code, "email", null]);
  }
});

test("the surface's code names no PIN and no page of its own", async () => {
  const CODE = /\bPINs?\b|\b[pP]in\b|\bpin[A-Z_]\w*|\w+Pin\b|surface[-_.]?pin|surface[-_.]?page/i;
  const files = [
    "apps/server/src/routes/app/surfaces.ts",
    "apps/server/test/surface-openapi.json",
    "apps/web/src/components/SurfaceLink.tsx",
    "apps/mobile/src/features/me/SurfaceLink.tsx",
    "apps/mobile/src/features/me/surface.ts",
    "packages/client/src/lib/surface-links.ts",
  ];
  for (const dir of ["packages/engine/src/surfaces", "apps/server/src/surface"]) {
    for await (const file of new Glob("*.ts").scan(join(ROOT, dir))) files.push(`${dir}/${file}`);
  }
  expect(files.length).toBeGreaterThan(12);
  for (const file of files) {
    expect([file, CODE.exec(read(file))?.[0] ?? null]).toEqual([file, null]);
  }
});
