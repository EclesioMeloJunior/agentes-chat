import { forwardRef } from "react";
import { cx } from "../cx";
import { Button, type ButtonProps } from "./Button";
import { useKitWords } from "./KitWords";

export interface CloseButtonProps extends Omit<ButtonProps, "variant" | "size" | "icon" | "iconOnly" | "children"> {
  /** Its name; "Close" in the person's language by default. */
  label?: string;
  /** Over art (a cover, a scene): on a round glass of its own, white. */
  glass?: boolean;
}

/**
 * The one close: a 32 square whose plate shows on hover, its × ink on the padding line of whatever it closes (in an
 * `.ac-acts` the glyph's air reaches out, `.ac-close`). Dialogs, details, side panels and cards all use it.
 */
export const CloseButton = forwardRef<HTMLButtonElement, CloseButtonProps>(function CloseButton(
  { label, glass, className, ...rest },
  ref,
) {
  const words = useKitWords();
  const name = label ?? words.close;
  return (
    <Button
      ref={ref}
      variant="ghost"
      size="sm"
      iconOnly
      icon="close"
      className={cx("ac-btn--glyph ac-close", glass && "ac-close--glass", className)}
      aria-label={name}
      title={name}
      {...rest}
    />
  );
});
