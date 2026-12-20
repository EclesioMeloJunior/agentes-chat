import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkTwins, listTwins, readConfig, type TwinsConfig } from "./parity";

const tree = (files: string[]) => {
  const root = mkdtempSync(join(tmpdir(), "twins-"));
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), "export {};\n");
  }
  return root;
};

const NONE: TwinsConfig = { extra: [], ignore: [] };

test("a phone component named as a web or kit one is a twin; index, parts, layouts, tests and stories are not", () => {
  const root = tree([
    "apps/web/src/components/Chip.tsx",
    "packages/ui/src/components/Button.tsx",
    "apps/web/src/components/index.tsx",
    "apps/web/src/components/parts.tsx",
    "apps/web/src/routes/_layout.tsx",
    "apps/web/src/components/Sky.test.tsx",
    "apps/web/src/components/Card.stories.tsx",
    "apps/web/src/lib/logic.ts",
    "apps/mobile/src/ui/Chip.tsx",
    "apps/mobile/src/ui/Button.tsx",
    "apps/mobile/app/index.tsx",
    "apps/mobile/src/ui/parts.tsx",
    "apps/mobile/app/_layout.tsx",
    "apps/mobile/src/ui/Sky.test.tsx",
    "apps/mobile/src/ui/Card.stories.tsx",
    "apps/mobile/src/lib/logic.ts",
    "apps/mobile/src/ui/Alone.tsx",
  ]);
  expect(listTwins(root, NONE)).toEqual([
    { name: "Button", web: ["packages/ui/src/components/Button.tsx"], phone: ["apps/mobile/src/ui/Button.tsx"] },
    { name: "Chip", web: ["apps/web/src/components/Chip.tsx"], phone: ["apps/mobile/src/ui/Chip.tsx"] },
  ]);
});

test("twins.json adds pairs under other names and drops names that mean unrelated things", () => {
  const root = tree([
    "apps/web/src/components/StatusDialog.tsx",
    "apps/web/src/components/live/status.tsx",
    "apps/mobile/src/features/StatusScreen.tsx",
    "apps/mobile/app/me/status.tsx",
  ]);
  const extra = {
    name: "Status",
    web: ["apps/web/src/components/StatusDialog.tsx"],
    phone: ["apps/mobile/src/features/StatusScreen.tsx"],
  };
  expect(listTwins(root, NONE).map((t) => t.name)).toEqual(["status"]);
  expect(listTwins(root, { extra: [extra], ignore: ["status"] })).toEqual([extra]);
});

const twins = [
  { name: "Chip", web: ["apps/web/src/Chip.tsx"], phone: ["apps/mobile/src/Chip.tsx"] },
  { name: "Sky", web: ["apps/web/src/Sky.tsx"], phone: ["apps/mobile/src/Sky.tsx"] },
  { name: "Cover", web: ["apps/web/src/Cover.tsx"], phone: ["apps/mobile/src/Cover.tsx"] },
];

test("check lists every twin changed on one side only", () => {
  const out = checkTwins(twins, [
    "apps/web/src/Chip.tsx",
    "./apps/mobile/src/Sky.tsx",
    "apps/web/src/Cover.tsx",
    "apps/mobile/src/Cover.tsx",
    "",
  ]);
  expect(out).toContain("| Chip | `apps/web/src/Chip.tsx` | `apps/mobile/src/Chip.tsx` |");
  expect(out).toContain("| Sky | `apps/mobile/src/Sky.tsx` | `apps/web/src/Sky.tsx` |");
  expect(out).not.toContain("| Cover");
});

test("a Phone: line explains web-only changes, a Web: line phone-only ones", () => {
  const changed = ["apps/web/src/Chip.tsx", "apps/mobile/src/Sky.tsx"];
  const phoneOnly = checkTwins(twins, changed, "Fixes the chip.\n\nPhone: the phone's chip never had the bug.\n");
  expect(phoneOnly).not.toContain("| Chip");
  expect(phoneOnly).toContain("| Sky");
  expect(phoneOnly).toContain("1 more changed on one side, explained in the description.");
  const both = checkTwins(twins, changed, "Phone: not there.\nWeb: not there either.");
  expect(both).toBe(
    "No web and phone twin changed on one side only.\n\n2 more changed on one side, explained in the description.\n",
  );
});

test("with no one-sided twin it says so in one line", () => {
  expect(checkTwins(twins, ["README.md"])).toBe("No web and phone twin changed on one side only.\n");
});

test("the CLI prints the check and exits 0 with one-sided twins", () => {
  const root = tree(["apps/web/src/Chip.tsx", "apps/mobile/src/Chip.tsx", "changed.txt", "twins.json"]);
  writeFileSync(join(root, "changed.txt"), "apps/web/src/Chip.tsx\n");
  writeFileSync(join(root, "twins.json"), JSON.stringify(NONE));
  const run = Bun.spawnSync([
    "bun",
    join(import.meta.dir, "parity.ts"),
    "check",
    "--root",
    root,
    "--twins",
    join(root, "twins.json"),
    "--files",
    join(root, "changed.txt"),
  ]);
  expect(run.exitCode).toBe(0);
  expect(run.stdout.toString()).toContain("| Chip |");
});

test("every path in the repository's twins.json exists, and every extra pair has both sides", () => {
  const root = join(import.meta.dir, "../..");
  const config = readConfig();
  expect(config.extra.length).toBeLessThanOrEqual(20);
  for (const twin of config.extra) {
    expect(twin.web.length).toBeGreaterThan(0);
    expect(twin.phone.length).toBeGreaterThan(0);
    for (const path of [...twin.web, ...twin.phone]) expect(existsSync(join(root, path))).toBe(true);
  }
});
