/**
 * Reads Chrome's PNG screenshots (8-bit RGB or RGBA, not interlaced) and finds what is drawn on them.
 */
import { inflateSync } from "node:zlib";

export type Image = { width: number; height: number; channels: number; pixels: Uint8Array };

export function decode(png: Uint8Array): Image {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  if (png.length < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a) {
    throw new Error("Not a PNG");
  }
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const [depth, type, , , interlace] = png.subarray(24, 29);
  if (depth !== 8 || (type !== 2 && type !== 6) || interlace !== 0) {
    throw new Error(`Unsupported PNG: bit depth ${depth}, colour type ${type}, interlace ${interlace}`);
  }
  const channels = type === 6 ? 4 : 3;
  const idat: Uint8Array[] = [];
  for (let at = 8; at + 8 <= png.length; ) {
    const length = view.getUint32(at);
    const kind = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (kind === "IDAT") idat.push(png.subarray(at + 8, at + 8 + length));
    if (kind === "IEND") break;
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) throw new Error("PNG data does not match its size");
  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = y * stride;
    const up = out - stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? (pixels[out + i - channels] as number) : 0;
      const b = y > 0 ? (pixels[up + i] as number) : 0;
      const c = y > 0 && i >= channels ? (pixels[up + i - channels] as number) : 0;
      let predictor: number;
      if (filter === 0) predictor = 0;
      else if (filter === 1) predictor = a;
      else if (filter === 2) predictor = b;
      else if (filter === 3) predictor = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else throw new Error(`Unknown PNG filter ${filter}`);
      pixels[out + i] = ((row[i] as number) + predictor) & 0xff;
    }
  }
  return { width, height, channels, pixels };
}

/**
 * The box of what is drawn on a plain page: the pixels that differ from the page's colour, the one at least three of
 * the four corners share (a soft shadow may reach the fourth). `null` when fewer share one (a screen or a scene,
 * nothing to trim), `"flat"` when every pixel has that colour.
 */
export function contentBox({ width, height, channels, pixels }: Image) {
  const at = (x: number, y: number) => (y * width + x) * channels;
  const corners = [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)];
  const same = (i: number, j: number) => {
    for (let k = 0; k < channels; k++) if (pixels[i + k] !== pixels[j + k]) return false;
    return true;
  };
  const page = corners.find((c) => corners.filter((d) => same(c, d)).length >= 3);
  if (page === undefined) return null;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (same(at(x, y), page)) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  if (right < 0) return "flat";
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** Where two pictures differ: the box around the pixels that differ, and how many do. */
export type Difference = { x: number; y: number; width: number; height: number; pixels: number };

/**
 * Where `b` differs from `a`, or null when they are the same. Pictures of two sizes are laid over each other from the
 * top left: a pixel only one of them has differs.
 */
export function difference(a: Image, b: Image): Difference | null {
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const rgba = (img: Image, x: number, y: number) => {
    if (x >= img.width || y >= img.height) return -1;
    const i = (y * img.width + x) * img.channels;
    const p = img.pixels;
    return (
      (((p[i] as number) << 24) |
        ((p[i + 1] as number) << 16) |
        ((p[i + 2] as number) << 8) |
        (img.channels === 4 ? (p[i + 3] as number) : 255)) >>>
      0
    );
  };
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  let pixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba(a, x, y) === rgba(b, x, y)) continue;
      pixels++;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return pixels ? { x: left, y: top, width: right - left + 1, height: bottom - top + 1, pixels } : null;
}
