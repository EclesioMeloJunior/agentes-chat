import { type CSSProperties, useEffect, useRef, useState } from "react";
import { WORK_AURA, workAuraColors, workAuraStops } from "../agent/aura";
import { onScreenNow } from "../device";
import type { AgentAppearance } from "./AgentLook";

/** The running light's sweep as a `conic-gradient`'s stops, each colour at its opacity. */
function sweep(dark: boolean, color: AgentAppearance["color"] | string | undefined): string {
  return workAuraStops(workAuraColors(color, dark))
    .map((s) => `color-mix(in srgb, ${s.color} ${Math.round(s.alpha * 100)}%, transparent) ${s.at * 360}deg`)
    .join(", ");
}

/**
 * The aura of an agent at work (`WORK_AURA`), drawn by `Avatar` round the face: a fine line in the agent's own tones
 * right outside the tile's edge, following its corners, that breathes, and a brighter light running round it (a
 * turning gradient the line shows through, a transform on the compositor), paused off screen. With reduced motion only
 * the line stays, stronger. Each face starts at its own point of the lap, so faces side by side never move in step. It
 * takes no room.
 */
export function AgentAura({ color }: { color: AgentAppearance["color"] | string | undefined }) {
  const host = useRef<HTMLSpanElement>(null);
  // Where in its lap the light starts, once per face.
  const [phase] = useState(() => Math.random() * WORK_AURA.lap);
  useEffect(() => {
    const el = host.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      const on = onScreenNow(entries);
      if (on !== undefined) el.dataset.paused = on ? "" : "true";
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <span
      ref={host}
      className="ac-aura"
      aria-hidden="true"
      style={
        {
          "--aura-glow-l": workAuraColors(color).glow,
          "--aura-glow-d": workAuraColors(color, true).glow,
          "--aura-sweep-l": sweep(false, color),
          "--aura-sweep-d": sweep(true, color),
          "--aura-lap": `${WORK_AURA.lap}s`,
          "--aura-phase": `${-phase}s`,
        } as CSSProperties
      }
    >
      <span className="ac-aura__light" />
    </span>
  );
}
