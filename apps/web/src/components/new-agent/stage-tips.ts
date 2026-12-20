import { useEffect, useState } from "react";

/**
 * What the workspace's right hand says on the first step's stage of "Criar agente" while nothing is chosen, one at a
 * time (`newAgentCard.tips.{tip}`; ADR 0164, addendum of 2026-12-13).
 */
export const STAGE_TIPS = ["what", "one", "template", "apps", "mention", "later"] as const;
export type StageTip = (typeof STAGE_TIPS)[number];
/** How long each one stays: time to read it twice. */
export const STAGE_TIP_MS = 7000;

/** The tip said now: the next one every few seconds while `on`, where it was when the stage shows it again. */
export function useStageTip(on: boolean): StageTip {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setAt((n) => (n + 1) % STAGE_TIPS.length), STAGE_TIP_MS);
    return () => clearInterval(timer);
  }, [on]);
  return STAGE_TIPS[at] ?? STAGE_TIPS[0];
}
