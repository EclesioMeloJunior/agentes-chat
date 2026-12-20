import { isPortMove, type ServerCheck } from "@agenteschat/client/lib/server";

/**
 * What the cover says (`data-showing` on its root), besides the server here's own states (`coverHere`): nothing yet (the
 * wordmark while the page loads), a workspace on a private network that is off here, no internet, a server out of
 * reach, something other than agentes.chat at its address, an app API one of the two no longer speaks, a page that
 * never painted.
 */
export type CoverState = "loading" | "private" | "offline" | "unreachable" | "notApp" | "tooOld" | "stuck";

/**
 * The server answers but the page never painted (cover.rs): it loads again after the first wait, again with the
 * web cache cleared after the second, and after the third the cover says it didn't open. Never a blank window.
 */
export const STUCK_STEPS_MS = [12_000, 24_000, 36_000] as const;

export type StuckAction = "reload" | "fresh" | "say";

/**
 * What the cover does now, `waited` ms into a showing with `taken` steps already done; null: nothing new. One step
 * per check, in order: a check that comes late (the window was hidden) still loads again before it says anything.
 */
export function stuckAction(waited: number, taken: number): { step: number; action: StuckAction } | null {
  const due = STUCK_STEPS_MS.filter((ms) => waited > ms).length;
  if (due <= taken) return null;
  const step = taken + 1;
  return { step, action: step === 1 ? "reload" : step === 2 ? "fresh" : "say" };
}

/**
 * What the server open now is, by its `checkServer` answer, while its page hasn't painted: moved to another port of its
 * own name (`to`, its 421 `server.moved`), something other than agentes.chat at that address (another program, an
 * error page), or itself (or nothing this answer can tell: the usual steps go on).
 */
export function answeredAs(
  server: string,
  answer: ServerCheck | null,
): { as: "moved"; to: string } | { as: "other" } | { as: "app" } {
  if (answer?.ok) return isPortMove(server, answer.server) ? { as: "moved", to: answer.server } : { as: "app" };
  return answer?.problem === "not-agentes" ? { as: "other" } : { as: "app" };
}
