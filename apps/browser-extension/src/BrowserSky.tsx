import {
  type AgentColor,
  cloudAt,
  isDarkSurface,
  PixelSky,
  prefersReducedMotion,
  type SkyFrame,
  softTones,
  starAt,
} from "@agenteschat/ui";
import { type RefObject, useLayoutEffect, useRef } from "react";

const area = { x0: 0, x1: 1, y0: 0.09, y1: 0.29 };

/** The app's sky fills the panel. An expanding ripple catches the pixels behind the face as the task changes. */
export function BrowserSky({
  color,
  stage,
  copy,
  paused,
}: {
  color: AgentColor;
  stage: string;
  copy: RefObject<HTMLDivElement | null>;
  paused: boolean;
}) {
  const pulse = useRef({ at: 0, stage: "" });
  useLayoutEffect(() => {
    pulse.current = { at: performance.now(), stage };
  }, [stage]);
  let night = false;
  function details({ buf, w, h, t, tones, still }: SkyFrame) {
    const draw = night ? starAt : cloudAt;
    for (let y = Math.floor(h * area.y0); y < Math.ceil(h * area.y1) + 5; y++) {
      for (let x = 0; x < w; x++) {
        const cell = draw(x, y, w, h, still ? 6 : t + 6, area);
        if (!cell) continue;
        const k = night ? cell + 1 : 2 - cell;
        buf[y * w + x] = tones[k] ?? 0;
      }
    }
  }
  return (
    <div className="sky" aria-hidden="true">
      <PixelSky
        options={() => {
          const age = (performance.now() - pulse.current.at) / 760;
          const ripple = age < 1 && !prefersReducedMotion() && !paused;
          return {
            pixel: 4,
            speed: paused ? 0 : 1,
            palette: (surface) => {
              night = isDarkSurface(surface);
              return softTones(color, surface);
            },
            light: paused ? 0 : 0.06,
            lightR: 0.13,
            calm: () => [copy.current],
            calmV: 0,
            calmPad: 15,
            base: (u, v, t) => {
              const wave = Math.sin(u * 5.8 + t * 0.34) * 0.035 + Math.cos(u * 8.1 - t * 0.46) * 0.018;
              const top = Math.max(0, 0.5 - v + wave);
              const foot = Math.max(0, v - 0.855 + wave) * 2.65;
              const dx = (u - 0.5) * 0.53;
              const dy = v - 0.345;
              const r2 = dx * dx + dy * dy;
              const glow = 0.25 * Math.exp(-r2 / 0.018);
              const ring = ripple ? 0.32 * (1 - age) * Math.exp(-((Math.sqrt(r2) - age * 0.38) ** 2) / 0.0018) : 0;
              return (0.84 * top + foot + glow + ring) * (paused ? 0.4 : night ? 0.72 : 1);
            },
            after: details,
          };
        }}
      />
    </div>
  );
}
