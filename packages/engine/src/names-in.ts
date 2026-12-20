/**
 * Who a message names, by @ or by name, the way the router reads it (ADR 0074) and the triage of a message sent while
 * an agent works (ADR 0112 addendum of 2026-12-13): a whole first name or handle, any case and accent.
 */

/** Someone a message can name: a person by first name or handle, an agent by handle or first name. */
export interface Nameable {
  id: string;
  /** A person's name, or an agent's `@handle`. */
  label: string;
  agent: boolean;
  keys: string[];
}

/** Lower case, no accents: how names are compared with a message's words. */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** A name's first word, folded ("Ana Clara" → "ana"). */
export const firstWord = (text: string) => fold(text).match(/[\p{L}\p{N}]+/u)?.[0] ?? "";

/**
 * Who `body` names besides `authorId`, by @ or by name: a whole first name or handle, any case and accent
 * ("boa noite BRÚNA" names Bruna).
 */
export function namesIn(body: string, nameable: Nameable[], authorId: string | null): Nameable[] {
  const text = fold(body);
  const words = new Set([...(text.match(/[\p{L}\p{N}]+/gu) ?? []), ...(text.match(/[\p{L}\p{N}_-]+/gu) ?? [])]);
  return nameable.filter((n) => n.id !== authorId && n.keys.some((k) => k.length > 1 && words.has(fold(k))));
}
