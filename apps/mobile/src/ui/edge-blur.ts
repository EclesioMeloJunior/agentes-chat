export type Edge = "top" | "bottom";

/**
 * The alpha mask applied directly to a single iOS material. The status bar stays blurred, then the effect
 * tapers through the title and reaches zero before the band's end. UIKit interpolates the samples in one
 * gradient. Both ends of the curve are flat so a message passing the name has no visible cutoff.
 */
export function edgeStrengths(edge: Edge, hold: number): number[] {
  const at = Math.min(0.9, Math.max(0, hold));
  const start = edge === "top" ? at + (1 - at) * 0.14 : at;
  const end = edge === "top" ? at + (1 - at) * 0.82 : 1;
  const samples = 32;
  const strengths = Array.from({ length: samples + 1 }, (_, i) => {
    const t = Math.min(1, Math.max(0, (i / samples - start) / (end - start)));
    return 1 - t * t * (3 - 2 * t);
  });
  return edge === "top" ? strengths : strengths.reverse();
}

/**
 * The page's color over the blur, at `edgeAlpha` on the edge, still strong at `hold` (a share of the band: the status
 * bar at the top, the field's foot at the bottom) and gone at the band's far end, so what passes under a bar's items
 * reads as color only and the conversation comes back clear past it. `locations` run from the band's top down, as the
 * gradient draws them, whichever its edge.
 */
export function edgeWash(
  edge: Edge,
  hold: number,
  edgeAlpha = 0.92,
): { alphas: [number, number, number]; locations: [number, number, number] } {
  const at = Math.min(0.9, Math.max(0, hold));
  const held = edgeAlpha * 0.86;
  return edge === "top"
    ? { alphas: [edgeAlpha, held, 0], locations: [0, at, 1] }
    : { alphas: [0, held, edgeAlpha], locations: [0, 1 - at, 1] };
}
