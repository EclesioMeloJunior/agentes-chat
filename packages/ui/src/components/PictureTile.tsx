import type { ReactNode } from "react";
import { cx } from "../cx";
import { PixelSpinner } from "./PixelSpinner";

/**
 * One choice of a picture picker (a camera's background): the picture fills a rounded tile, the chosen one sits in an
 * ink ring, and the one being applied shows the kit's loader over its picture. Its name is its label and its tip.
 */
export function PictureTile({
  label,
  pressed,
  busy = false,
  disabled = false,
  onClick,
  className,
  children,
}: {
  label: string;
  pressed: boolean;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
  /** The picture (a canvas, an image or an icon), centred and filling the tile. */
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={cx("ac-picture-tile", className)}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
      {busy && (
        <span className="ac-picture-tile__busy">
          <PixelSpinner size={16} />
        </span>
      )}
    </button>
  );
}
