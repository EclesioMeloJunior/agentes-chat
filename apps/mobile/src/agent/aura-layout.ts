import { workAuraWidth } from "@agenteschat/ui/agent/aura";

/** A member's body can sit off centre to make room for a hat, brim or scarf. */
export function auraLayout(size: number, side: number, body?: { x: number; y: number; inner: number }) {
  const edge = body?.inner ?? side;
  const width = workAuraWidth(edge);
  // A point past the line on each side for its smoothed edge.
  const box = Math.ceil(edge + width * 2) + 2;
  const left = (body?.x ?? (size - edge) / 2) + (edge - box) / 2;
  const top = (body?.y ?? (size - edge) / 2) + (edge - box) / 2;
  return { side: edge, width, box, left, top };
}
