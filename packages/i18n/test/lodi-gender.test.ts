import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isFeminineName } from "../src/format";

const ROOT = join(import.meta.dir, "../../..");

/** Every file holding Portuguese copy: the apps, the help pages, the legal text, emails and push notifications. */
const PT_BR_FILES = [
  "packages/i18n/src/pt-BR.ts",
  "packages/i18n/src/help/pages.pt-BR.ts",
  "packages/i18n/src/legal/privacy.pt-BR.ts",
  "packages/i18n/src/legal/terms.pt-BR.ts",
  "apps/mobile/src/features/i18n/keys.pt-BR.ts",
  "apps/mobile/src/i18n/keys.pt-BR.ts",
  "apps/mobile/assets/locales/pt-BR.json",
  "apps/desktop/src/i18n/keys.pt-BR.ts",
  "packages/engine/src/email/words/pt-BR.ts",
  "packages/engine/src/push/messages/pt-BR.ts",
];

const FEMININE_LODI = /(^|[^\p{L}])(a|à|da|na|pela|dela|A|À|Da|Na|Pela) Lodi\b/u;

/** The file's lines outside comments, which are English and may say "a Lodi section". */
const copyLines = (file: string) =>
  readFileSync(join(ROOT, file), "utf8")
    .split("\n")
    .map((line, i) => ({ line, at: i + 1 }))
    .filter(({ line }) => !/^\s*(\/\/|\/\*|\*)/.test(line));

describe("Lodi is masculine in Portuguese", () => {
  test("its name reads as masculine, so every gendered template says o/do/pelo Lodi", () => {
    expect(isFeminineName("Lodi")).toBe(false);
  });

  test.each(PT_BR_FILES)("%s never writes a/da/pela Lodi", (file) => {
    const found = copyLines(file)
      .filter(({ line }) => FEMININE_LODI.test(line))
      .map(({ at, line }) => `${file}:${at}: ${line.trim()}`);
    expect(found).toEqual([]);
  });
});
