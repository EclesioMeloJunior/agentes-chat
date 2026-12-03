import { expect, test } from "bun:test";
import type { RightHandPlace } from "../src/api/types";
import { placeAudienceKey, rightHandPlaceFacts } from "../src/lib/right-hand";

const WORKSPACE = { machineId: "m-server", name: "Server", online: true };
const MAC = { machineId: "m-mac", name: "Mac", os: "darwin", online: true, audience: "owner" as const };
const place = (p: Partial<RightHandPlace>): RightHandPlace => ({
  current: { machineId: WORKSPACE.machineId, own: false },
  fallback: null,
  workspace: WORKSPACE,
  canPick: true,
  computers: [MAC],
  ...p,
});

test("the row's line: why it went back, that its own computer is offline, or what working there means", () => {
  expect(rightHandPlaceFacts(undefined)).toBeNull();
  expect(rightHandPlaceFacts(place({}))).toMatchObject({ own: null, line: null, value: WORKSPACE.machineId });
  expect(rightHandPlaceFacts(place({ current: { machineId: MAC.machineId, own: true } }))?.line).toEqual({
    key: "rightHand.place.own",
    computer: "Mac",
  });
  const offline = place({ current: { machineId: MAC.machineId, own: true }, computers: [{ ...MAC, online: false }] });
  expect(rightHandPlaceFacts(offline)?.line?.key).toBe("rightHand.place.offlineLine");
  expect(rightHandPlaceFacts(place({ fallback: { reason: "role", name: "Mac" }, canPick: false }))).toMatchObject({
    line: { key: "rightHand.place.role", computer: "Mac" },
    choices: [],
  });
  expect(rightHandPlaceFacts(place({ fallback: { reason: "gone", name: null } }))?.line).toEqual({
    key: "rightHand.place.gone",
    computer: "",
  });
});

test("who else uses a computer of theirs", () => {
  expect(placeAudienceKey("owner")).toBe("rightHand.place.onlyYou");
  expect(placeAudienceKey("people")).toBe("rightHand.place.people");
  expect(placeAudienceKey("everyone")).toBe("rightHand.place.everyone");
});
