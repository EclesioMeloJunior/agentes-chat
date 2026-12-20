import type { HTMLAttributes, Ref } from "react";
import { cx } from "../cx";

/** A step of the spacing scale (`--space-N`), or the form's rhythm: fields apart (`form`), a label from its control (`field`). */
export type LayoutGap = 1 | 2 | 3 | 4 | 6 | 8 | "form" | "field";

interface PieceProps extends HTMLAttributes<HTMLElement> {
  /** The element. A `ul` or `ol` loses the browser's list margin, padding and bullets; any other keeps its own styles. */
  as?: "div" | "section" | "header" | "footer" | "nav" | "ul" | "ol" | "li" | "form" | "span";
  /** Passed on `as Ref<never>`: every tag `as` takes is an HTMLElement, but TypeScript wants a ref fitting all at once. */
  ref?: Ref<HTMLElement>;
}

/**
 * Children one under another, `gap` apart. Like `Row` and `Fill`, it places its children and draws nothing: no
 * margin, padding or colour, so a screen never needs to restyle it, and a kit part inside keeps its own look.
 */
export function Stack({
  as: Tag = "div",
  gap = 3,
  align,
  className,
  ref,
  ...rest
}: PieceProps & { gap?: LayoutGap; align?: "start" | "center" | "end" | "stretch" }) {
  return (
    <Tag
      ref={ref as Ref<never>}
      className={cx("ac-lay-stack", `ac-lay--gap-${gap}`, align && `ac-lay--align-${align}`, className)}
      {...rest}
    />
  );
}

/**
 * Children side by side, centred on one line. `wrap` lets them flow onto more lines (a cluster), `rowGap` apart.
 * Only a `Fill` shrinks below its content: any other child keeps its width, and an unbreakable word in it runs past the
 * row. The kit's helpers come first: `.ac-acts` for a row of action buttons (it nudges ghost plates), `.ac-actline` for
 * words with actions that go under them when there is no room, `.ac-actrow` for words and one control,
 * `.ac-iconline` / `.ac-faceline` for an icon or a face beside a line. Row is for what none of those covers; never put
 * a Row's class and a helper on one element, the helper's gap wins.
 */
export function Row({
  as: Tag = "div",
  gap = 3,
  align = "center",
  justify,
  wrap,
  rowGap,
  className,
  ref,
  ...rest
}: PieceProps & {
  gap?: LayoutGap;
  align?: "center" | "start" | "baseline" | "end";
  justify?: "start" | "between" | "end";
  wrap?: boolean;
  rowGap?: LayoutGap;
}) {
  return (
    <Tag
      ref={ref as Ref<never>}
      className={cx(
        "ac-lay-row",
        `ac-lay--gap-${gap}`,
        `ac-lay--align-${align}`,
        justify && `ac-lay--justify-${justify}`,
        wrap && "ac-lay--wrap",
        wrap && rowGap !== undefined && `ac-lay--rowgap-${rowGap}`,
        className,
      )}
      {...rest}
    />
  );
}

/**
 * The child of a `Row` that takes the room left; whatever follows it sits at the row's end. In a `wrap` row it never
 * takes a line of its own (it starts from no width), so it is squeezed to what its line leaves: words with actions that
 * should go under them are an `.ac-actline`.
 */
export function Fill({ as: Tag = "div", className, ref, ...rest }: PieceProps) {
  return <Tag ref={ref as Ref<never>} className={cx("ac-lay-fill", className)} {...rest} />;
}
