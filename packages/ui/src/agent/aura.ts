import { type AgentColorName, bodyTones } from "./engine.js";

/**
 * The aura an agent at work wears (web `Avatar`, phone `AuraFace`): a fine line in its own body tones on its face's
 * edge, following its corners, that breathes, with a brighter light running round it once a `lap` (seconds). One sign
 * of work on every surface, `workAuraWidth` wide and nothing past it (no blur, no gap), so it reads at a glance without
 * taking room, smudging the face or crossing the words beside it.
 * - `tail`: the share of the turn the running light's fading trail covers.
 * - `glow`: the line's own opacity; `stillGlow` with reduced motion, where the running light and the breathing go.
 * - `breathe`: the opacities the whole aura goes between, once a lap.
 */
export const WORK_AURA = { lap: 2.8, tail: 0.53, glow: 0.34, stillGlow: 0.5, breathe: [0.75, 1] } as const;

/** How wide the aura's line round a face of `side` px is, in px: right outside its edge, finer on a smaller face. */
export function workAuraWidth(side: number): number {
  if (side <= 24) return 1.5;
  if (side <= 36) return 2;
  if (side <= 56) return 2.5;
  return 3;
}

/**
 * How far the aura drawn for a face of `side` px reaches from the face's centre: its outer edge is the tile's outline
 * grown by the line's width (the tile's corners, 30% of its side, grown with it), the farthest point a corner's.
 */
export function workAuraReach(side: number): number {
  const width = workAuraWidth(side);
  const corner = side * 0.3 + width;
  return (side / 2 + width - corner) * Math.SQRT2 + corner;
}

/**
 * The aura's colours, all the agent's own body tones: the line, and the running light from the end of its trail to
 * its head. On a dark ground the light runs to white past the lightest tone; on a light one to the deepest, so the
 * head always stands out from the ground it moves on.
 */
export function workAuraColors(
  color?: AgentColorName | string,
  dark = false,
): { glow: string; tail: string; mid: string; head: string } {
  // Five tones, deep (0) to light (4).
  const t = bodyTones(color) as [string, string, string, string, string];
  return dark
    ? { glow: t[3], tail: t[3], mid: t[4], head: "#ffffff" }
    : { glow: t[1], tail: t[1], mid: t[1], head: t[0] };
}

/**
 * The running light as a sweep round the face's centre, clockwise from where it starts: positions in turns (0..1)
 * with the colour and opacity at each, nothing before the trail, the head last. Web `conic-gradient`, phone Skia sweep
 * shader.
 */
export function workAuraStops(
  c: ReturnType<typeof workAuraColors>,
): readonly { at: number; color: string; alpha: number }[] {
  const start = 1 - WORK_AURA.tail;
  return [
    { at: 0, color: c.tail, alpha: 0 },
    { at: start, color: c.tail, alpha: 0 },
    { at: start + WORK_AURA.tail * 0.47, color: c.tail, alpha: 0.65 },
    { at: 0.92, color: c.mid, alpha: 1 },
    { at: 1, color: c.head, alpha: 1 },
  ];
}
