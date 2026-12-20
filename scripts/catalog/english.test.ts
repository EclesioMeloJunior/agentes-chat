import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ENGLISH, english } from "../../apps/web/stories/english";

const root = join(import.meta.dir, "../..");

test("every Portuguese phrase the screen stories put in English is still in the fake workspace's seed", () => {
  const files = ["apps/web/test/fake-api.ts", ...new Bun.Glob("apps/web/test/fakes/*.ts").scanSync(root)];
  const seed = files.map((file) => readFileSync(join(root, file), "utf8")).join("\n");
  expect(Object.keys(ENGLISH).filter((phrase) => !seed.includes(phrase))).toEqual([]);
});

test("whole strings, lines past a Markdown mark, and the seed's templates", () => {
  expect(english("Revisão de PR")).toBe("PR review");
  expect(english("# Revisão de PR\n\n1. Leia o diff inteiro.\n2. Rode os testes.")).toBe(
    "# PR review\n\n1. Read the whole diff.\n2. Run the tests.",
  );
  expect(english("Instruções de Ada.")).toBe("Instructions for Ada.");
  expect(english("walter@acme.com.br")).toBe("walter@example.com");
  expect(english("Revisão de PR, e mais")).toBe("Revisão de PR, e mais");
  expect(english("2,6")).toBe("2.6");
  expect(english("O erro `TypeError` em `/api/checkout` começou às 18:04, logo depois do último deploy.")).toBe(
    "The `TypeError` error in `/api/checkout` started at 18:04, right after the last deploy.",
  );
});
