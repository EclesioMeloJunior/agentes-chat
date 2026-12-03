import type { AppLocale } from "@agenteschat/i18n/locale";
import { fillPluralGaps, type LocaleStrings } from "@agenteschat/i18n/plurals";

/**
 * The plural forms `fillPluralGaps` adds for a language ("many", "zero"), asked of it on one key: the list of languages
 * stays the shared package's own.
 */
const added = new Map<AppLocale, readonly string[]>();
function formsAdded(code: AppLocale): readonly string[] {
  let forms = added.get(code);
  if (!forms) {
    forms = Object.keys(fillPluralGaps(code, { k_other: "" }))
      .filter((k) => k !== "k_other")
      .map((k) => k.slice("k_".length));
    added.set(code, forms);
  }
  return forms;
}

/**
 * `fillPluralGaps` without copying what it leaves as it was: only the objects that get a form are new, every other
 * branch is the one given. The shared strings are some 19 thousand, and a launch in Portuguese copied them all.
 */
export function withPluralGaps(code: AppLocale, strings: LocaleStrings): LocaleStrings {
  const forms = formsAdded(code);
  if (forms.length === 0) return strings;
  const walk = (node: LocaleStrings): LocaleStrings => {
    let out: LocaleStrings | null = null;
    for (const key of Object.keys(node)) {
      const value = node[key] as string | LocaleStrings;
      if (typeof value !== "string") {
        const next = walk(value);
        if (next !== value) {
          out ??= { ...node };
          out[key] = next;
        }
        continue;
      }
      if (!key.endsWith("_other")) continue;
      const base = key.slice(0, -"_other".length);
      for (const form of forms) {
        const name = `${base}_${form}`;
        if (name in node) continue;
        out ??= { ...node };
        out[name] = value;
      }
    }
    return out ?? node;
  };
  return walk(strings);
}
