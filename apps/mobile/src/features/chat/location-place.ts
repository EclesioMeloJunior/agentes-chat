/**
 * The phone's side of a location request (ADR 0277) that needs no native module: the place in one line from what the
 * device's geocoder named, whether the person allowed only an approximate point, the accuracy the server takes, and how
 * a decided one ended. `expo-location`'s shapes are read structurally, so tests run without it.
 */
import type { AgentQuestion } from "@agenteschat/client";

/** What the device's geocoder names (`expo-location`'s `LocationGeocodedAddress`, the parts read here). */
export interface GeocodedPlace {
  name?: string | null;
  street?: string | null;
  streetNumber?: string | null;
  district?: string | null;
  city?: string | null;
  subregion?: string | null;
  region?: string | null;
  /** Android's own line for the whole address. */
  formattedAddress?: string | null;
}

/** The longest place the server keeps (`LOCATION_ADDRESS_MAX`): a longer one would be cut there. */
export const ADDRESS_MAX = 200;

const clean = (part: string | null | undefined) => part?.replace(/\s+/g, " ").trim() || null;

/**
 * The place in one line, as people say it: the street and its number, the neighborhood, the city ("Rua Augusta, 1200,
 * Consolação, São Paulo"). Without a street, the place's own name; with nothing of its own, the system's whole line
 * (Android). A part that repeats the one before it (a city named as its district) is said once. Null when the geocoder
 * named nothing.
 */
export function addressLine(place: GeocodedPlace | null | undefined): string | null {
  if (!place) return null;
  const street = clean(place.street);
  const number = clean(place.streetNumber);
  const head = street ? (number ? `${street}, ${number}` : street) : clean(place.name);
  const parts: string[] = [];
  for (const part of [head, clean(place.district), clean(place.city) ?? clean(place.subregion)]) {
    if (part && !parts.some((p) => p.toLowerCase() === part.toLowerCase())) parts.push(part);
  }
  const line = parts.length > 0 ? parts.join(", ") : clean(place.formattedAddress);
  return line ? line.slice(0, ADDRESS_MAX).trim() : null;
}

/** The permission as `expo-location` answers it, the parts read here. */
export interface LocationGrant {
  ios?: { accuracy?: string | null } | null;
  android?: { accuracy?: string | null } | null;
}

/** The person allowed only an approximate point: Precise Location off on iOS, the approximate choice on Android. */
export const isApproximate = (grant: LocationGrant) =>
  grant.ios?.accuracy === "reduced" || grant.android?.accuracy === "coarse";

/** The point's accuracy radius in meters as the server takes it: whole, from 0 up to 1,000 km; unknown is 0. */
export const accuracyMeters = (accuracy: number | null | undefined) =>
  typeof accuracy === "number" && Number.isFinite(accuracy)
    ? Math.min(1_000_000, Math.max(0, Math.round(accuracy)))
    : 0;

/**
 * How a decided location request ended, for its card's result line: shared (by someone else: `by`), taken back by the
 * agent, declined (by someone else: `by`), refused here because it had already ended (`taken`), answered by a reply in
 * words in the conversation (a person answered it with no place), or closed with no answer (it expired).
 */
export type LocationOutcome =
  | { kind: "shared"; by: string | null; approximate: boolean }
  | { kind: "withdrawn" }
  | { kind: "declined"; by: string | null }
  | { kind: "taken" }
  | { kind: "answeredInChat" }
  | { kind: "closed" };

export function locationOutcome(
  q: Pick<AgentQuestion, "answeredByUserId" | "withdrawn" | "dismissed" | "sharedLocation">,
  meId: string | null,
  taken: boolean,
): LocationOutcome {
  const by = q.answeredByUserId && q.answeredByUserId !== meId ? q.answeredByUserId : null;
  if (q.sharedLocation) return { kind: "shared", by, approximate: q.sharedLocation.approximate };
  if (q.withdrawn) return { kind: "withdrawn" };
  if (q.dismissed) return { kind: "declined", by };
  if (taken) return { kind: "taken" };
  return q.answeredByUserId ? { kind: "answeredInChat" } : { kind: "closed" };
}
