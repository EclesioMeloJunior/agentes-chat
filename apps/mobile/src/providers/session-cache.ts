/**
 * What the cache does as whose session it is becomes known or changes (`SessionProvider`): "keep" it as it is, "clear"
 * it (nothing of anyone stays), "reload" it (everything read again, with the new session's cookie), or both.
 */
export type CacheStep = "keep" | "clear" | "reload" | "clear-reload";

/**
 * `before`: who the session was (undefined until it was first known, null for nobody); `now`: who it is; `cached`: who
 * the cached `me` belongs to (undefined when there is none, null when `me` was read as nobody). A launch that finds the
 * person who saved the snapshot keeps it: no clearing, no reading every list again (pure).
 */
export function cacheStep(
  before: string | null | undefined,
  now: string | null,
  cached: string | null | undefined,
): CacheStep {
  if (before === now) return "keep";
  if (!now) return "clear";
  if (before === undefined) {
    if (cached === undefined || cached === now) return "keep";
    return cached === null ? "reload" : "clear-reload";
  }
  return before === null ? "reload" : "clear-reload";
}
