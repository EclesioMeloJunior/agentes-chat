import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOCALE_CODES } from "../src/locale";
import { leaves } from "./leaves";

const ROOT = join(import.meta.dir, "../../..");
const ELLIPSIS = /(…|\.\.\.)\s*$/;
/** Work going on, shown while it lasts ("Saving…", "{{name}} is typing…", "Paired. Connecting…"): keeps its ellipsis. */
const PROGRESS = /(^|[.·]\s|\}\}\s(is |are )?)\p{L}{3,}ing\b/u;

/** Each surface's strings: the key prefix its screens use, its English and pt-BR sources and its other languages. */
const SURFACES = [
  {
    prefix: "",
    en: ["packages/i18n/src/en.ts", "en"],
    pt: ["packages/i18n/src/pt-BR.ts", "ptBR"],
    dir: "packages/i18n/src/locales",
  },
  {
    prefix: "mobile.",
    en: ["apps/mobile/src/i18n/keys.en.ts", "mobileEn"],
    pt: ["apps/mobile/src/i18n/keys.pt-BR.ts", "mobilePtBR"],
    dir: "apps/mobile/src/i18n/locales",
  },
  {
    prefix: "mobile.",
    en: ["apps/mobile/src/features/i18n/keys.en.ts", "featureKeysEn"],
    pt: ["apps/mobile/src/features/i18n/keys.pt-BR.ts", "featureKeysPtBR"],
    dir: "apps/mobile/src/features/i18n/locales",
  },
  {
    prefix: "desktop.",
    en: ["apps/desktop/src/i18n/keys.en.ts", "desktopEn"],
    pt: ["apps/desktop/src/i18n/keys.pt-BR.ts", "desktopPtBR"],
    dir: "apps/desktop/src/i18n/locales",
  },
] as const;

/** Every language's text by full key ("mobile.remind.custom"). */
const text = new Map<string, Map<string, string>>(LOCALE_CODES.map((c) => [c, new Map()]));
for (const s of SURFACES) {
  for (const code of LOCALE_CODES) {
    const ts = code === "en" ? s.en : code === "pt-BR" ? s.pt : null;
    const tree = ts
      ? (await import(join(ROOT, ts[0])))[ts[1]]
      : JSON.parse(readFileSync(join(ROOT, s.dir, `${code}.json`), "utf8"));
    for (const [key, value] of leaves(tree)) if (typeof value === "string") text.get(code)?.set(s.prefix + key, value);
  }
}

/** The menu bar's and the tray's labels, all sent at once: every key named there labels a menu item. */
const MENU_FILES = ["apps/desktop/src/control/menu-labels.ts"];
const SOURCES = ["apps/web/src", "apps/desktop/src", "apps/mobile/src", "apps/mobile/app", "packages/ui/src"];
/** `t("a.b")`, `t(cond ? "a" : "b")` and `t(\`a.${x}\`)` (a prefix: every key under it). */
const KEY = /\bt\(\s*(?:[^"'`()]*\?\s*)?["'`]([\w.-]+)(?:\$\{|["'`](?:\s*:\s*["'`]([\w.-]+)["'`])?)/g;
/** A prop or field naming what a control says: `label`, `confirmLabel`, `aria-label`, `accessibilityLabel`. */
const LABEL_PROP = /\b\w*[lL]abel\s*[:=]\s*\{?[^;{},\n]*$/;
const LABEL_TAG = /^(a|button|Link|Pressable|\w*Button|\w*Item|\w*Row|\w*Option)$/;

/** The keys a button, a link or a menu item shows as its words, from the screens' code. */
function labelKeys(): Set<string> {
  const keys = new Set<string>();
  const en = text.get("en") ?? new Map<string, string>();
  // A key naming a group (`t("desktop.menu", { returnObjects: true })`) or plural forms labels each string under it.
  const add = (key: string) => {
    if (en.has(key)) keys.add(key);
    else
      for (const known of en.keys())
        if (known.startsWith(key.endsWith(".") ? key : `${key}.`) || known.startsWith(`${key}_`)) keys.add(known);
  };
  const addAll = (m: RegExpMatchArray) => {
    for (const key of [m[1], m[2]]) if (key) add(key);
  };
  for (const file of MENU_FILES) for (const m of readFileSync(join(ROOT, file), "utf8").matchAll(KEY)) addAll(m);
  for (const dir of SOURCES)
    for (const file of new Bun.Glob("**/*.{ts,tsx}").scanSync(join(ROOT, dir))) {
      const src = readFileSync(join(ROOT, dir, file), "utf8");
      for (const m of src.matchAll(KEY)) {
        const before = src.slice(Math.max(0, m.index - 600), m.index);
        if (LABEL_PROP.test(before)) {
          addAll(m);
          continue;
        }
        // Inside a label element's children: its opening tag closed, not yet closed itself.
        const open = [...before.matchAll(/<([A-Za-z][\w.]*)\b/g)].at(-1);
        if (!open) continue;
        const rest = before.slice(open.index);
        const tag = open[1] ?? "";
        const isLabel = LABEL_TAG.test(tag.split(".").at(-1) ?? "") || (tag === "span" && rest.includes("menu__label"));
        if (isLabel && /[^=]>/.test(rest.slice(tag.length + 1)) && !rest.includes("</") && !rest.includes("/>"))
          addAll(m);
      }
    }
  return keys;
}

test("no button, link or menu item ends its label with an ellipsis, in any language", () => {
  const keys = labelKeys();
  expect(keys.size).toBeGreaterThan(500);
  const wrong: string[] = [];
  for (const key of keys) {
    const en = text.get("en")?.get(key) ?? "";
    if (PROGRESS.test(en)) continue;
    for (const code of LOCALE_CODES) {
      const said = text.get(code)?.get(key);
      if (said && ELLIPSIS.test(said)) wrong.push(`${code} ${key}: ${said}`);
    }
  }
  expect(wrong).toEqual([]);
});
