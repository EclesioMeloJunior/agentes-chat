import { InlineIcon, type TextVariant } from "@/ui";
import type { StatusWords } from "./logic";

/**
 * A status line's words inside a `Text` of `variant`: a person's as written, an agent's with our icon before its
 * words (`IconWords`), in the line's own colour.
 */
export function StatusWordsText({
  words,
  variant,
  color,
  cap,
}: {
  words: StatusWords;
  variant: TextVariant;
  color: string;
  cap?: number | undefined;
}) {
  if (typeof words === "string") return words;
  return (
    <>
      {words.lead}
      {words.icon ? <InlineIcon name={words.icon} variant={variant} color={color} {...(cap ? { cap } : {})} /> : null}
      {words.text}
    </>
  );
}
