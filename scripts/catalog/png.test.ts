import { expect, test } from "bun:test";
import { deflateSync } from "node:zlib";
import { contentBox, decode, difference, type Image } from "./png";

/**
 * A PNG of `image`, row `y` written with filter `filterOf(y)`, its data split over `parts` IDAT chunks. CRCs are left
 * at zero: `decode` does not read them.
 */
function encode(
  { width, height, channels, pixels }: Image,
  filterOf: (y: number) => number = () => 0,
  header = {},
  parts = 1,
) {
  const ihdr = { depth: 8, type: channels === 4 ? 6 : 2, interlace: 0, ...header };
  const stride = width * channels;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const filter = filterOf(y);
    raw[y * (stride + 1)] = filter;
    for (let i = 0; i < stride; i++) {
      const px = (yy: number, ii: number) => (yy < 0 || ii < 0 ? 0 : (pixels[yy * stride + ii] as number));
      const a = px(y, i - channels);
      const b = px(y - 1, i);
      const c = px(y - 1, i - channels);
      const p = a + b - c;
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c;
      const predictor = [0, a, b, (a + b) >> 1, paeth][filter] as number;
      raw[y * (stride + 1) + 1 + i] = (px(y, i) - predictor) & 0xff;
    }
  }
  const chunk = (kind: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    new DataView(out.buffer).setUint32(0, data.length);
    out.set(new TextEncoder().encode(kind), 4);
    out.set(data, 8);
    return out;
  };
  const head = new Uint8Array(13);
  new DataView(head.buffer).setUint32(0, width);
  new DataView(head.buffer).setUint32(4, height);
  head.set([ihdr.depth, ihdr.type, 0, 0, ihdr.interlace], 8);
  const data = deflateSync(raw);
  const size = Math.ceil(data.length / parts);
  return Buffer.concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    ...Array.from({ length: parts }, (_, i) => chunk("IDAT", data.subarray(i * size, (i + 1) * size))),
    chunk("IEND", new Uint8Array()),
  ]);
}

/** A white page with the given rectangles drawn on it, in RGB. */
function page(width: number, height: number, rects: { x: number; y: number; w: number; h: number; rgb: number[] }[]) {
  const pixels = new Uint8Array(width * height * 3).fill(255);
  for (const r of rects)
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) pixels.set(r.rgb, (y * width + x) * 3);
  return { width, height, channels: 3, pixels };
}

test.each([3, 4])("every filter, %i channels, decodes back to the same pixels", (channels) => {
  const width = 7;
  const height = 10;
  const pixels = new Uint8Array(width * height * channels).map((_, i) => (i * 37 + (i >> 3) * 11) & 0xff);
  const image = { width, height, channels, pixels };
  for (const filterOf of [...[0, 1, 2, 3, 4].map((f) => () => f), (y: number) => y % 5]) {
    expect(decode(encode(image, filterOf))).toEqual(image);
  }
});

test("data split over several IDAT chunks is read whole, and a file cut short is refused", () => {
  const image = {
    width: 9,
    height: 12,
    channels: 3,
    pixels: new Uint8Array(9 * 12 * 3).map((_, i) => (i * 53) & 0xff),
  };
  const png = encode(image, (y) => y % 5, {}, 3);
  expect(decode(png)).toEqual(image);
  expect(() => decode(png.subarray(0, png.length - 30))).toThrow();
});

test("anything but 8-bit RGB or RGBA, not interlaced, is refused", () => {
  const image = page(2, 2, []);
  expect(() => decode(encode(image, undefined, { depth: 16 }))).toThrow("bit depth 16");
  expect(() => decode(encode(image, undefined, { type: 3 }))).toThrow("colour type 3");
  expect(() => decode(encode(image, undefined, { interlace: 1 }))).toThrow("interlace 1");
  expect(() => decode(new Uint8Array(40))).toThrow("Not a PNG");
});

test("a part on a plain page: the box of its pixels", () => {
  const image = page(40, 30, [
    { x: 5, y: 6, w: 10, h: 4, rgb: [0, 0, 0] },
    { x: 20, y: 12, w: 3, h: 3, rgb: [51, 102, 204] },
  ]);
  expect(contentBox(decode(encode(image)))).toEqual({ x: 5, y: 6, width: 18, height: 9 });
});

test("a page of one colour is flat", () => {
  expect(contentBox(page(40, 30, []))).toBe("flat");
});

test("a page with only two corners alike is left as it is", () => {
  expect(contentBox(page(40, 30, [{ x: 0, y: 0, w: 10, h: 30, rgb: [20, 20, 30] }]))).toBeNull();
});

test("three corners alike are the page: a soft shadow in the fourth does not block the box", () => {
  const image = page(40, 30, [
    { x: 2, y: 2, w: 12, h: 8, rgb: [0, 0, 0] },
    { x: 0, y: 29, w: 1, h: 1, rgb: [250, 250, 249] },
  ]);
  expect(contentBox(image)).toEqual({ x: 0, y: 2, width: 14, height: 28 });
});

test("a part touching an edge reaches that edge", () => {
  expect(contentBox(page(40, 30, [{ x: 0, y: 10, w: 5, h: 10, rgb: [0, 0, 0] }]))).toEqual({
    x: 0,
    y: 10,
    width: 5,
    height: 10,
  });
});

test("two takes alike differ nowhere", () => {
  const a = page(40, 30, [{ x: 5, y: 6, w: 10, h: 4, rgb: [0, 0, 0] }]);
  expect(difference(a, page(40, 30, [{ x: 5, y: 6, w: 10, h: 4, rgb: [0, 0, 0] }]))).toBeNull();
});

test("where two takes differ: the box around every differing pixel, and how many differ", () => {
  const a = page(40, 30, [{ x: 30, y: 2, w: 4, h: 4, rgb: [237, 238, 252] }]);
  const b = page(40, 30, [
    { x: 30, y: 2, w: 4, h: 4, rgb: [241, 243, 253] },
    { x: 8, y: 25, w: 1, h: 1, rgb: [254, 255, 255] },
  ]);
  expect(difference(a, b)).toEqual({ x: 8, y: 2, width: 26, height: 24, pixels: 17 });
});

test("takes of two sizes: what only the larger has differs", () => {
  const rgba = (width: number, height: number) => ({
    width,
    height,
    channels: 4,
    pixels: new Uint8Array(width * height * 4).fill(255),
  });
  expect(difference(rgba(10, 8), rgba(10, 10))).toEqual({ x: 0, y: 8, width: 10, height: 2, pixels: 20 });
  expect(difference(rgba(10, 8), page(10, 8, []))).toBeNull();
});
