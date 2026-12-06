import { AlphaType, ColorType, FilterMode, Image, MipmapMode, type SkImage, Skia } from "@shopify/react-native-skia";
import { useMemo } from "react";
import { cellPixels } from "./logic";

/** Hard cell edges, as the web's `image-rendering: pixelated`. */
const NEAREST = { filter: FilterMode.Nearest, mipmap: MipmapMode.None };

/**
 * A field of chart or dither cells as one image, a pixel per cell (ADR 0135 §22): `tones[value]` for each cell, clear
 * where there is none. At 1-point cells a path of rects held thousands of them per chart; the image is one texture.
 */
export function cellImage(
  cells: ArrayLike<number>,
  cols: number,
  rows: number,
  tones: readonly (string | null | undefined)[],
): SkImage | null {
  if (cols <= 0 || rows <= 0) return null;
  return Skia.Image.MakeImage(
    { width: cols, height: rows, alphaType: AlphaType.Premul, colorType: ColorType.RGBA_8888 },
    Skia.Data.fromBytes(cellPixels(cells, cols, rows, tones)),
    cols * 4,
  );
}

/**
 * The cells drawn inside a Skia `Canvas` at (`x`, `y`), `cell` points a cell, sampled nearest so each stays a square.
 * Clip it as the cells' paths were (the curve, the shape). `cells` and `tones` keep their identity between renders
 * (memoized by the caller): a new image is made only when they change.
 */
export function CellImage({
  cells,
  cols,
  rows,
  tones,
  cell = 1,
  x = 0,
  y = 0,
}: {
  cells: ArrayLike<number>;
  cols: number;
  rows: number;
  tones: readonly (string | null | undefined)[];
  cell?: number;
  x?: number;
  y?: number;
}) {
  const image = useMemo(() => cellImage(cells, cols, rows, tones), [cells, cols, rows, tones]);
  if (!image) return null;
  return <Image image={image} x={x} y={y} width={cols * cell} height={rows * cell} fit="fill" sampling={NEAREST} />;
}
