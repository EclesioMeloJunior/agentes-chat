/**
 * What a change to the web app's UI adds against the rules in apps/web/AGENTS.md, one line per finding:
 *
 *   bun scripts/ui-check.ts <files...>     a CSS or TSX file under apps/web/src; anything else is skipped
 *   bun scripts/ui-check.ts --hook         a Claude Code PostToolUse hook: the edited file from the hook's JSON on stdin
 *
 * Only lines the branch adds count (against its merge base with origin/main; a new file, or no such base, counts whole),
 * so an old file's debts stay out of the way. It reports and never fails: the exit code is always 0. What CI holds are
 * the counters in apps/web/test/ratchets and scripts/ui-counters.ts.
 */
import { readFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..");

export type Finding = { line: number; rule: string; message: string };

/** `--name: <n>px` tokens of tokens.css by value, for the families a raw value may be named by. */
export function tokensByPx(css: string) {
  const family = (prefix: string) => {
    const out = new Map<number, string>();
    for (const m of css.matchAll(new RegExp(`(--${prefix}-[a-z0-9]+)\\s*:\\s*(\\d+(?:\\.\\d+)?)px\\s*;`, "g")))
      if (!out.has(Number(m[2]))) out.set(Number(m[2]), m[1] ?? "");
    return out;
  };
  return { space: family("space"), radius: family("radius"), text: family("text"), height: family("control-h") };
}
export type Tokens = ReturnType<typeof tokensByPx>;

/**
 * Comments blanked out, line breaks kept, so a finding's line is the file's. A `/*` right after a word, a quote or
 * a `*` is inside a string (`accept="image/*"`), not a comment.
 */
const blank = (s: string) => s.replace(/[^\n]/g, " ");
export const withoutComments = (text: string, tsx: boolean) => {
  const css = text.replace(/(?<![\w"'`*])\/\*[\s\S]*?\*\//g, blank);
  return tsx ? css.replace(/(?<![:"'`\\])\/\/[^\n]*/g, blank) : css;
};
export const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;
const pxValues = (value: string) => [...value.matchAll(/(-?\d*\.?\d+)px\b/g)].map((m) => Math.abs(Number(m[1])));

function cssFindings(css: string, tokens: Tokens): Finding[] {
  const out: Finding[] = [];
  for (const m of css.matchAll(/(?<![\w(-])([a-z-]+)\s*:\s*([^;{}]+)/g)) {
    const [, prop = "", value = ""] = m;
    const line = lineAt(css, m.index);
    const name = (map: Map<number, string>, rule: string, what: string) => {
      for (const px of pxValues(value)) {
        const token = map.get(px);
        if (token) out.push({ line, rule, message: `${prop}: ${px}px is var(${token}) (${what})` });
      }
    };
    if (/^(padding|margin)(-[a-z-]+)?$|^(row-|column-)?gap$/.test(prop))
      for (const px of pxValues(value).filter((n) => n !== 0)) {
        const token = tokens.space.get(px);
        out.push(
          token
            ? { line, rule: "spacing-raw", message: `${prop}: ${px}px is var(${token})` }
            : { line, rule: "spacing-offscale", message: `${prop}: ${px}px is off the 4/8/12/16/24/32 scale` },
        );
      }
    else if (/^border(-[a-z]+)*-radius$/.test(prop)) name(tokens.radius, "radius-raw", "the kit's radius");
    else if (prop === "font-size") name(tokens.text, "type-raw", "the kit's type scale");
    else if (/^(min-|max-)?height$/.test(prop)) name(tokens.height, "control-height", "a control height");
    for (const hex of value.match(/#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/gi) ?? [])
      out.push({ line, rule: "hex-colour", message: `${hex}: a colour comes from a token, so both themes get it` });
  }
  // A selector naming a kit class: the innermost text before each `{`, after the last declaration or block.
  for (const m of css.matchAll(/([^{};]+)\{/g)) {
    const selector = (m[1] ?? "").trim();
    if (selector.startsWith("@")) continue;
    for (const kit of new Set(selector.match(/\.ac-[\w-]+/g) ?? []))
      out.push({
        line: lineAt(css, m.index + (m[1] ?? "").indexOf(kit)),
        rule: "kit-class",
        message: `${kit} is the kit's: change it in packages/ui (a prop or a variant), not from app CSS`,
      });
  }
  return out;
}

const KIT_CONTROL: Record<string, string> = {
  button: "Button (or CloseButton, MoreMenu)",
  input: "Input, SearchInput, Checkbox or Select",
  textarea: "Textarea",
};

function tsxFindings(tsx: string): Finding[] {
  const out: Finding[] = [];
  for (const m of tsx.matchAll(/<(button|input|textarea)(?=[\s/>])/g))
    out.push({
      line: lineAt(tsx, m.index),
      rule: "raw-control",
      message: `<${m[1]}> is the kit's ${KIT_CONTROL[m[1] ?? ""]}`,
    });
  for (const m of tsx.matchAll(/(?<!href=)["'`]#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/gi))
    out.push({
      line: lineAt(tsx, m.index),
      rule: "hex-colour",
      message: `${m[0].slice(1)}: a colour comes from a token, so both themes get it`,
    });
  return out;
}

/** Every finding in a file of apps/web/src, by line. */
export function check(path: string, text: string, tokens: Tokens): Finding[] {
  if (!path.startsWith("apps/web/src/")) return [];
  if (path.endsWith(".css")) return cssFindings(withoutComments(text, false), tokens);
  if (path.endsWith(".tsx")) return tsxFindings(withoutComments(text, true));
  return [];
}

const git = (...args: string[]) => {
  const run = Bun.spawnSync(["git", ...args], { cwd: ROOT });
  return run.success ? run.stdout.toString() : null;
};

/** The lines the branch adds to a file, or null when all of it is new (or there is no base to compare with). */
function addedLines(path: string): Set<number> | null {
  const base = git("merge-base", "HEAD", "origin/main")?.trim();
  if (!base || git("cat-file", "-e", `${base}:${path}`) === null) return null;
  const lines = new Set<number>();
  for (const m of (git("diff", "--unified=0", "--no-color", base, "--", path) ?? "").matchAll(
    /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm,
  )) {
    const start = Number(m[1]);
    for (let n = 0; n < Number(m[2] ?? 1); n++) lines.add(start + n);
  }
  return lines;
}

function report(paths: string[]) {
  const tokens = tokensByPx(readFileSync(join(ROOT, "packages/ui/src/styles/tokens.css"), "utf8"));
  const lines: string[] = [];
  for (const given of paths) {
    const path = relative(ROOT, isAbsolute(given) ? given : join(process.cwd(), given));
    if (!/^apps\/web\/src\/.*\.(css|tsx)$/.test(path)) continue;
    let text: string;
    try {
      text = readFileSync(join(ROOT, path), "utf8");
    } catch {
      continue;
    }
    const added = addedLines(path);
    for (const f of check(path, text, tokens))
      if (!added || added.has(f.line)) lines.push(`${path}:${f.line} ${f.rule}: ${f.message}`);
  }
  return lines;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[0] === "--hook") {
    let file: unknown;
    try {
      file = JSON.parse(await Bun.stdin.text())?.tool_input?.file_path;
    } catch {}
    const lines = typeof file === "string" ? report([file]) : [];
    if (lines.length > 0)
      console.log(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: "PostToolUse",
            additionalContext: `UI rules (apps/web/AGENTS.md):\n${lines.join("\n")}`,
          },
        }),
      );
  } else for (const line of report(args)) console.log(line);
}
