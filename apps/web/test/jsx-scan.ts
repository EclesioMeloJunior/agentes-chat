/**
 * The props of each `<Tag …>` in a TSX source, read up to the `>` that closes the opening tag (braces counted, so an
 * arrow's `=>` inside a prop doesn't end it). A source scan, not a parser: strings holding braces can mislead it, which
 * a ratchet only needs to read the same way every time.
 */
export function jsxProps(source: string, tag: string): string[] {
  return jsxTags(source, tag).map((t) => t.props);
}

/** Each `<Tag …>` with where it starts in the source, and its props as `jsxProps` reads them. */
export function jsxTags(source: string, tag: string) {
  const out: { index: number; props: string }[] = [];
  const open = new RegExp(`<${tag}(?=[\\s/>])`, "g");
  for (const m of source.matchAll(open)) {
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < source.length; i++) {
      const c = source[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    out.push({ index: m.index, props: source.slice(m.index + m[0].length, i) });
  }
  return out;
}

/** Count per path of `count(source)`, keeping only the paths with some. */
export function countBy(paths: string[], read: (path: string) => string, count: (source: string) => number) {
  const out: Record<string, number> = {};
  for (const p of paths) {
    const n = count(read(p));
    if (n > 0) out[p] = n;
  }
  return out;
}
