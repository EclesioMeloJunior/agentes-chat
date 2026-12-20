/**
 * Web and phone twins: components the phone app re-implements from the web. A fix on one side often never reaches
 * the other, so a pull request that changes one side of a twin and not the other is pointed out (never blocked).
 *
 *   bun scripts/catalog/parity.ts list
 *   bun scripts/catalog/parity.ts check --files <changed paths, one per line> [--body <pull request description>]
 *
 * A twin is a `.tsx` in the phone app whose name also exists on the web or in the kit, plus the pairs in `twins.json`
 * the name can't find (`extra`), minus the names that mean unrelated things on each side (`ignore`).
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";

export type Twin = { name: string; web: string[]; phone: string[] };
export type TwinsConfig = { extra: Twin[]; ignore: string[] };

const ROOT = join(import.meta.dir, "../..");
const WEB_DIRS = ["apps/web/src", "packages/ui/src"];
const PHONE_DIRS = ["apps/mobile/app", "apps/mobile/src"];
const SKIPPED = new Set(["index", "parts", "_layout"]);

function components(root: string, dirs: string[]): Map<string, string[]> {
  const byName = new Map<string, string[]>();
  for (const dir of dirs.filter((d) => existsSync(join(root, d)))) {
    for (const file of new Bun.Glob("**/*.tsx").scanSync({ cwd: join(root, dir), onlyFiles: true })) {
      if (file.includes("node_modules/") || /\.(test|spec|stories)\.tsx$/.test(file)) continue;
      const name = basename(file, ".tsx");
      if (SKIPPED.has(name)) continue;
      byName.set(name, [...(byName.get(name) ?? []), `${dir}/${file}`]);
    }
  }
  return byName;
}

export function listTwins(root: string, config: TwinsConfig): Twin[] {
  const web = components(root, WEB_DIRS);
  const phone = components(root, PHONE_DIRS);
  const ignore = new Set(config.ignore);
  const byRule = [...phone]
    .filter(([name]) => web.has(name) && !ignore.has(name))
    .map(([name, paths]) => ({ name, web: (web.get(name) ?? []).sort(), phone: paths.sort() }));
  return [...byRule, ...config.extra].sort((a, b) => a.name.localeCompare(b.name));
}

/** The description's own word for it: "Phone: …" says why the phone needs no change, "Web: …" the reverse. */
const explanation = (body: string, side: "Phone" | "Web") =>
  body.split("\n").find((line) => line.trimStart().startsWith(`${side}:`));

export function checkTwins(twins: Twin[], changedPaths: string[], body = ""): string {
  const changed = new Set(changedPaths.map((p) => p.trim().replace(/^\.\//, "")).filter(Boolean));
  const rows: string[] = [];
  let explained = 0;
  for (const twin of twins) {
    const web = twin.web.filter((p) => changed.has(p));
    const phone = twin.phone.filter((p) => changed.has(p));
    if (web.length > 0 === phone.length > 0) continue;
    const [side, files, other] =
      web.length > 0 ? (["Phone", web, twin.phone] as const) : (["Web", phone, twin.web] as const);
    if (explanation(body, side)) {
      explained++;
      continue;
    }
    const code = (paths: readonly string[]) => paths.map((p) => `\`${p}\``).join("<br>");
    rows.push(`| ${twin.name} | ${code(files)} | ${code(other)} |`);
  }
  const note = explained > 0 ? `\n\n${explained} more changed on one side, explained in the description.` : "";
  if (rows.length === 0) return `No web and phone twin changed on one side only.${note}\n`;
  return [
    "### Web and phone twins changed on one side",
    "",
    "Bring the change to the other side too, or say why not in the description: a line starting `Phone:` when only " +
      "the web changed, `Web:` when only the phone did. This is advice, it blocks nothing.",
    "",
    "| Twin | Changed | Not changed |",
    "| --- | --- | --- |",
    ...rows,
  ]
    .join("\n")
    .concat(note, "\n");
}

export const readConfig = (file = join(import.meta.dir, "twins.json")): TwinsConfig =>
  JSON.parse(readFileSync(file, "utf8"));

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      files: { type: "string" },
      body: { type: "string" },
      root: { type: "string" },
      twins: { type: "string" },
    },
  });
  const twins = listTwins(values.root ?? ROOT, readConfig(values.twins));
  if (positionals[0] === "list") {
    console.log(JSON.stringify(twins, null, 2));
  } else if (positionals[0] === "check" && values.files) {
    const body = values.body ? readFileSync(values.body, "utf8") : "";
    process.stdout.write(checkTwins(twins, readFileSync(values.files, "utf8").split("\n"), body));
  } else {
    console.error("usage: parity.ts list | check --files <file> [--body <file>] [--root <dir>] [--twins <file>]");
    process.exit(2);
  }
}
