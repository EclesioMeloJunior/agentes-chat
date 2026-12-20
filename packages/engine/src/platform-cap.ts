/**
 * The platform AI for the month (ADR 0079 §5) as an error: what a judgment refused past it throws, and the words an
 * agent gets for it. Apart from `limits.ts`, which reads the database, so the screen layer can tell it too.
 */

/** A routing decision's error past the workspace's platform AI for the month: only @mentions start agents there. */
export const PLATFORM_CAP = "platform_cap" as const;

/**
 * Past the platform AI for the month, the workspace's own key refused the small model that answers in Jev's place (ADR
 * 0079 amendment of 2026-12-16): a judgment that can't be had this month, like the cap itself (`isPlatformCapError`),
 * and said so in words an agent can pass on, with the provider's reason.
 */
export class PlatformCapRefusedError extends Error {
  readonly code = PLATFORM_CAP;
  constructor(
    readonly model: string,
    readonly reason: string,
  ) {
    super(
      `this workspace used up its platform AI for the month, and its own AI key refused the small model that decides in its place (${model}): ${reason}. Tell the person: an admin can raise the platform AI in billing, or allow ${model} on the workspace's AI key`,
    );
    this.name = "PlatformCapRefusedError";
  }
}

/** A judgment refused by the platform cap: Jev refused (`PLATFORM_CAP`), or the workspace's own key after it. */
export const isPlatformCapError = (error: unknown) =>
  error instanceof PlatformCapRefusedError || (error instanceof Error && error.message === PLATFORM_CAP);

/** What an agent reads for a cap error (`isPlatformCapError`): never the bare code. */
export const platformCapWords = (error: unknown) =>
  error instanceof PlatformCapRefusedError
    ? error.message
    : "this workspace used up its platform AI for the month, which decides this. Tell the person: an admin can raise the platform AI in billing";
