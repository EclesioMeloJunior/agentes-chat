import { fieldSource } from "@/sky/shaders";
import { DISSOLVE, PHOTO_SEED, SPARK } from "./logic";

const hex = (n: number) => (n / 255).toFixed(4);
const sparkRgb = [SPARK.slice(1, 3), SPARK.slice(3, 5), SPARK.slice(5, 7)].map((h) => hex(Number.parseInt(h, 16)));

/**
 * The sky of the swipe to You as one SkSL shader (ADR 0035, addendum of 2026-12-05), on the workspace sky's own
 * palette and field (`fieldSource("workspace")`: the same tones, Bayer steps and 4-point cells as the sky behind
 * Chats' title and You's band). Cells are counted from the window's top-left (`origin`), so the band over
 * Chats and the cover You starts under fall on the same grid and the push between them shows no seam.
 *
 * Over Chats (`morph` 0): the band from the left edge to `reach` (`./logic.ts` `bandField` mirrors it for the
 * tests), and the mark in it: where a cell of the mark has arrived the shader draws nothing, so the faces drawn under
 * the band (the logo and your photo, real views) show through; a cell arriving is a spark; one still to come is sky,
 * opaque even where the sky is thin, so nothing of the faces shows before its turn. Its order is the agent engine's
 * (`drawAgent`'s `progress`).
 *
 * In You (`morph` 0 → 1): the same full sky lifts into You's band. Its foot rises from below the screen to the band's
 * bottom (`foot`), and inside the band each cell turns into You's own (`WorkspaceSky fade={0.4}` in a box from `room`
 * above the page, `headH` tall, in the page's own cells: the same field, time and clouds or stars), laid over the
 * page's color (`under`) as that band is, so the cover ends as what it covers.
 */
export const YOU_SKY_SHADER = `${fieldSource("workspace")}
uniform float2 origin;
uniform float reach;
uniform float dens;
uniform float clearing;
uniform float2 mark;
uniform float2 markBox;
uniform float markScale;
uniform float markOn;
uniform float4 logo;
uniform float2 logoCut;
uniform float4 photo;
uniform float photoN;
uniform float logoP;
uniform float photoP;
uniform float morph;
uniform float foot;
uniform float headH;
uniform float room;
uniform float4 under;

float bandField(float x, float y) {
  if (x >= reach) return 0.0;
  float d = min(${DISSOLVE.toFixed(1)}, reach * 0.55);
  float span = max(60.0, reach);
  float base = 0.4 + 0.22 * (1.0 - y / size.y);
  float f = dens * (1.0 - smooth01(reach - d, reach, x)) * (base + 0.16 * (1.0 - smooth01(0.0, span, x)));
  if (foot < size.y + 60.0) f *= 1.0 - smooth01(foot - 56.0, foot, y);
  if (clearing > 0.0) {
    float dx = (x - mark.x) / 40.0;
    float dy = (y - mark.y) / 46.0;
    f *= 1.0 - 0.75 * clearing * exp(-(dx * dx + dy * dy));
  }
  return f;
}

bool inShape(float2 p, float s, float r, float c) {
  if (p.x < 0.0 || p.y < 0.0 || p.x > s || p.y > s) return false;
  float k = (p.x < s * 0.5 && p.y > s * 0.5) ? c : r;
  if ((p.x < k || p.x > s - k) && (p.y < k || p.y > s - k)) {
    float2 d = p - float2(p.x < s * 0.5 ? k : s - k, p.y < s * 0.5 ? k : s - k);
    return dot(d, d) <= k * k;
  }
  return true;
}

float arrival(float2 c, float n, float2 seed, float progress) {
  float u = (c.x + 0.5) / n;
  float v = (c.y + 0.5) / n;
  float order = 0.55 * fract(sin((c.x + seed.x) * 12.9898 + (c.y + seed.y) * 78.233) * 43758.5453);
  order += 0.45 * ((1.0 - v) * 0.6 + u * 0.4);
  return progress * 1.15 - order;
}

float formed(float a) {
  return a <= 0.0 ? -1.0 : (a < 0.08 ? 1.0 : 0.0);
}

float markAt(float2 q) {
  if (photo.w > 0.5) {
    float2 d = q - photo.xy;
    float r = photo.z - 0.5;
    if (dot(d, d) <= r * r) {
      if (photoP >= 1.0) return 0.0;
      float2 c = floor((d + photo.z) / (2.0 * photo.z / photoN));
      return formed(arrival(c, photoN, float2(${PHOTO_SEED[0].toFixed(1)}, ${PHOTO_SEED[1].toFixed(1)}), photoP));
    }
  }
  float2 l = q - logo.xy;
  if (inShape(l - 0.5, logo.z - 1.0, max(0.0, logo.w - 0.5), max(0.0, logoCut.x - 0.5))) {
    if (logoP >= 1.0) return 0.0;
    return formed(arrival(floor(l / (logo.z / logoCut.y)), logoCut.y, float2(0.0), logoP));
  }
  return 2.0;
}

half4 main(float2 pos) {
  if (morph <= 0.0 && pos.x >= reach + px) return half4(0.0);
  float2 g = pos + origin;
  float X = floor(g.x / px);
  float Y = floor(g.y / px);
  float m = 2.0;
  if (markOn > 0.5) {
    m = markAt((pos - mark) / markScale + markBox * 0.5);
    if (m > -0.5 && m < 0.5) return half4(0.0);
    if (m > 0.5 && m < 1.5) return half4(${sparkRgb.join(", ")}, 1.0);
  }
  float f = bandField(X * px + px * 0.5 - origin.x, Y * px + px * 0.5 - origin.y);
  float a = 1.0;
  float th = bayer(X, Y);
  float o = 0.0;
  float by = pos.y + room;
  bool head = morph > 0.0 && by < headH;
  if (head) {
    float w = max(2.0, ceil(size.x / px));
    float h = max(2.0, ceil(headH / px));
    float hx = floor(pos.x / px);
    float hy = floor(by / px);
    float yy = by / headH;
    f = mix(f, clamp(field(hx / w, hy / h, hx, hy), 0.0, 1.0), morph);
    a = mix(1.0, yy < 0.4 ? 1.0 : clamp(1.0 - (yy - 0.4) / 0.6, 0.0, 1.0), morph);
    th = bayer(hx, hy);
    o = overlay(hx, hy, w, h);
    if (morph <= th) o = 0.0;
  } else if (morph > 0.0) {
    f *= 1.0 - morph;
    a = 1.0 - morph;
  }
  float s = clamp(f, 0.0, 1.0) * top;
  float b = floor(s);
  float idx = min((s - b > th) ? b + 1.0 : b, top);
  if (o > 0.5) idx = o > 1.5 ? 7.0 : 6.0;
  if (head) {
    float4 c = tone(idx);
    return half4(c.rgb * a + under.rgb * (1.0 - a), 1.0);
  }
  if (idx < 0.5) return m < -0.5 ? half4(tone(0.0).rgb, 1.0) : half4(0.0);
  float4 c = tone(idx);
  return half4(c.rgb * a, a);
}
`;
