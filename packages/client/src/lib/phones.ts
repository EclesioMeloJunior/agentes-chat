/**
 * Phone numbers written in a message, as links that call them. Only shapes that read as a phone number and nothing
 * else: a country code (`+55 21 96875-0271`), an area code in parentheses (`(21) 96875-0271`, `(415) 555-0123`), a
 * two-digit area code before a dashed number (`21 96875-0271`), a dashed mobile number (`96875-0271`), the US's
 * `415-555-0123` and toll-free `0800 123 4567`. A year range (`2025-2026`), a date, a price, an id or a postal code
 * stays as written, and so does anything inside a longer run of digits or a word.
 */
const PHONE = new RegExp(
  [
    // +55 21 96875-0271, +1 (415) 555-0123, +44 20 7946 0958
    String.raw`\+\d{1,3}[ .-]?\(?\d{1,4}\)?(?:[ .-]?\d{2,5}){1,4}`,
    // (21) 96875-0271, (21)968750271, (415) 555-0123
    String.raw`\(\d{2,3}\) ?\d{3,5}[ .-]?\d{4}`,
    // 21 96875-0271, 21 3456-7890
    String.raw`\d{2} 9?\d{4}[.-]\d{4}`,
    // 0800 123 4567, 0300-123-4567
    String.raw`0[3589]00[ -]?\d{3}[ -]?\d{4}`,
    // 415-555-0123, 415.555.0123
    String.raw`\d{3}[.-]\d{3}[.-]\d{4}`,
    // 96875-0271
    String.raw`9\d{4}-\d{4}`,
  ]
    .map((shape) => `(?:${shape})`)
    .join("|"),
  "g",
);
/** Not right after a letter, a digit or what joins an address, a path, an id or a sum to it. */
const BEFORE = /[\p{L}\p{N}_+/.:=#@$€£%&-]/u;
/** Not right before a letter, a digit, or a mark followed by a digit (`96875-0271-3`, `0271.5`). */
const AFTER = /^(?:[\p{L}\p{N}_@/]|[-.,:]\d)/u;
/** The digits a number may have (E.164 allows 15; a local number has at least 8). */
const MIN_DIGITS = 8;
const MAX_DIGITS = 15;

/** A number as a `tel:` address: its digits, after a "+" when it was written with one. */
export function telOf(number: string): string {
  const digits = number.replace(/\D/g, "");
  return `tel:${number.trimStart().startsWith("+") ? "+" : ""}${digits}`;
}

export interface PhonePart {
  text: string;
  /** A phone number's `tel:` address (`telOf`); absent for the words around it. */
  tel?: string;
}

/** The words of `text` with the phone numbers in it apart, each with its `tel:` address. */
export function splitPhones(text: string): PhonePart[] {
  // Most text has no run of digits long enough to be one: nothing to look for.
  if (!/\d{4}/.test(text)) return [{ text }];
  const out: PhonePart[] = [];
  let last = 0;
  for (const m of text.matchAll(PHONE)) {
    const at = m.index ?? 0;
    const found = m[0];
    const end = at + found.length;
    const digits = found.replace(/\D/g, "").length;
    if (digits < MIN_DIGITS || digits > MAX_DIGITS) continue;
    if (at > 0 && BEFORE.test(text[at - 1] ?? "")) continue;
    if (AFTER.test(text.slice(end, end + 2))) continue;
    if (at > last) out.push({ text: text.slice(last, at) });
    out.push({ text: found, tel: telOf(found) });
    last = end;
  }
  if (last === 0) return [{ text }];
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}
