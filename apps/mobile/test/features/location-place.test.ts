import { describe, expect, test } from "bun:test";
import {
  ADDRESS_MAX,
  accuracyMeters,
  addressLine,
  isApproximate,
  locationOutcome,
} from "../../src/features/chat/location-place";

describe("the place a location request shares", () => {
  test("one line as people say it: the street and its number, the neighborhood, the city", () => {
    expect(
      addressLine({ street: "Rua Augusta", streetNumber: "1200", district: "Consolação", city: "São Paulo" }),
    ).toBe("Rua Augusta, 1200, Consolação, São Paulo");
    // No number: the street alone; no street: the place's own name.
    expect(addressLine({ street: "Rua Augusta", city: "São Paulo" })).toBe("Rua Augusta, São Paulo");
    expect(addressLine({ name: "Parque Ibirapuera", district: "Vila Mariana", city: "São Paulo" })).toBe(
      "Parque Ibirapuera, Vila Mariana, São Paulo",
    );
    // No city: the subregion in its place.
    expect(addressLine({ street: "Main St", streetNumber: "5", subregion: "Kings County" })).toBe(
      "Main St, 5, Kings County",
    );
  });

  test("a part that repeats the one before it is said once, and blanks are dropped", () => {
    expect(addressLine({ name: "São Paulo", district: "são paulo", city: "SÃO PAULO" })).toBe("São Paulo");
    expect(addressLine({ street: "  Rua   Augusta ", streetNumber: " ", district: "", city: "São Paulo" })).toBe(
      "Rua Augusta, São Paulo",
    );
  });

  test("with nothing of its own, the system's whole line (Android); with nothing at all, none", () => {
    expect(addressLine({ formattedAddress: "1600 Amphitheatre Pkwy, Mountain View, CA" })).toBe(
      "1600 Amphitheatre Pkwy, Mountain View, CA",
    );
    expect(addressLine({})).toBeNull();
    expect(addressLine(null)).toBeNull();
    expect(addressLine(undefined)).toBeNull();
  });

  test("never longer than the server keeps", () => {
    const line = addressLine({ name: "x".repeat(500), city: "São Paulo" });
    expect(line?.length).toBe(ADDRESS_MAX);
    expect(ADDRESS_MAX).toBe(200);
  });
});

describe("what the phone says about the point", () => {
  test("approximate when the person allowed only that: Precise Location off on iOS, the approximate choice on Android", () => {
    expect(isApproximate({ ios: { accuracy: "reduced" } })).toBe(true);
    expect(isApproximate({ android: { accuracy: "coarse" } })).toBe(true);
    expect(isApproximate({ ios: { accuracy: "full" } })).toBe(false);
    expect(isApproximate({ android: { accuracy: "fine" } })).toBe(false);
    expect(isApproximate({})).toBe(false);
  });

  test("its accuracy in whole meters, from 0 up to 1,000 km; unknown is 0", () => {
    expect(accuracyMeters(12.6)).toBe(13);
    expect(accuracyMeters(-4)).toBe(0);
    expect(accuracyMeters(5_000_000)).toBe(1_000_000);
    expect(accuracyMeters(null)).toBe(0);
    expect(accuracyMeters(undefined)).toBe(0);
    expect(accuracyMeters(Number.NaN)).toBe(0);
    expect(accuracyMeters(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("how a decided location request ended", () => {
  const q = (over: Partial<Parameters<typeof locationOutcome>[0]>) => ({ answeredByUserId: null, ...over });

  test("shared: by the person reading it, or by someone else, approximate when the device gave only that", () => {
    const place = { address: "Rua Augusta, São Paulo", approximate: false };
    expect(locationOutcome(q({ answeredByUserId: "me", sharedLocation: place }), "me", false)).toEqual({
      kind: "shared",
      by: null,
      approximate: false,
    });
    expect(
      locationOutcome(q({ answeredByUserId: "ana", sharedLocation: { ...place, approximate: true } }), "me", false),
    ).toEqual({ kind: "shared", by: "ana", approximate: true });
  });

  test("a reply in words answers it in the conversation, never as shared; no one answering, it closed", () => {
    expect(locationOutcome(q({ answeredByUserId: "me", sharedLocation: null }), "me", false)).toEqual({
      kind: "answeredInChat",
    });
    expect(locationOutcome(q({}), "me", false)).toEqual({ kind: "closed" });
  });

  test("declined, taken back by the agent, or refused here because it had already ended", () => {
    expect(locationOutcome(q({ answeredByUserId: "me", dismissed: true }), "me", false)).toEqual({
      kind: "declined",
      by: null,
    });
    expect(locationOutcome(q({ answeredByUserId: "ana", dismissed: true }), "me", false)).toEqual({
      kind: "declined",
      by: "ana",
    });
    expect(locationOutcome(q({ withdrawn: true }), "me", false)).toEqual({ kind: "withdrawn" });
    expect(locationOutcome(q({}), "me", true)).toEqual({ kind: "taken" });
  });
});
