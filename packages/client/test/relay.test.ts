import { expect, test } from "bun:test";
import type { RelayEvent } from "../src/api/types";
import { connectOnWebLink, parseRelayReturn, RELAY_PORT, relayHeard } from "../src/lib/relay";

const at = (host: string, query: string) => `http://${host}:${RELAY_PORT}/api/app/connectors/oauth/callback?${query}`;

test("a pasted return: this computer's address in either spelling, its fields only", () => {
  expect(parseRelayReturn(`  ${at("127.0.0.1", "state=s1&code=c%202&scope=x")}  `)).toEqual({
    state: "s1",
    code: "c 2",
  });
  expect(parseRelayReturn(at("localhost", "code=c&state=s1&iss=https%3A%2F%2Fas.example.com"))).toEqual({
    state: "s1",
    code: "c",
    iss: "https://as.example.com",
  });
  // The vendor said no: its words, short, never a code.
  expect(parseRelayReturn(at("127.0.0.1", "state=s1&error=access_denied&error_description=No"))).toEqual({
    error: "access_denied",
    description: "No",
  });
});

test("anything else isn't a return: another host, port, path or scheme, missing fields, junk", () => {
  for (const text of [
    "https://app.example.com/api/app/connectors/oauth/callback?state=s&code=c",
    `http://127.0.0.2:${RELAY_PORT}/api/app/connectors/oauth/callback?state=s&code=c`,
    "http://127.0.0.1:4310/api/app/connectors/oauth/callback?state=s&code=c",
    `http://127.0.0.1:${RELAY_PORT}/other?state=s&code=c`,
    `https://127.0.0.1:${RELAY_PORT}/api/app/connectors/oauth/callback?state=s&code=c`,
    at("127.0.0.1", "state=s"),
    at("127.0.0.1", `state=${"s".repeat(201)}&code=c`),
    "not an address",
    "",
  ]) {
    expect(parseRelayReturn(text)).toBeNull();
  }
});

test("what was heard of one sign-in: each desktop app once, its latest word, and how it ended", () => {
  const events: RelayEvent[] = [
    { type: "connector.relay.ready", pendingId: "p1", device: "Example Mac", deviceId: "d1" },
    { type: "connector.relay.ready", pendingId: "p2", device: "Other", deviceId: "d9" },
    { type: "connector.relay.ready", pendingId: "p1", device: "Example PC", deviceId: "d2", busy: true },
    { type: "connector.relay.ready", pendingId: "p1", device: "Example Mac", deviceId: "d1" },
    { type: "connector.relay.done", pendingId: "p1", error: "cancelled" },
  ];
  expect(relayHeard(events, "p1")).toEqual({
    devices: [
      { device: "Example PC", deviceId: "d2", busy: true },
      { device: "Example Mac", deviceId: "d1", busy: false },
    ],
    done: { type: "connector.relay.done", pendingId: "p1", error: "cancelled" },
  });
  expect(relayHeard(events, "p3")).toEqual({ devices: [], done: null });
});

test("the phone's link to a computer: the service's page on the web, or the connect dialog for a server by address", () => {
  expect(connectOnWebLink("https://app.example.com/", "o1", { service: "canva" })).toBe(
    "https://app.example.com/org/o1/connectors?service=canva",
  );
  expect(connectOnWebLink("https://app.example.com", "o1", { address: "https://mcp.example.com/mcp?x=1" })).toBe(
    "https://app.example.com/org/o1/connectors?address=https%3A%2F%2Fmcp.example.com%2Fmcp%3Fx%3D1",
  );
  expect(connectOnWebLink("https://app.example.com", "o1")).toBe("https://app.example.com/org/o1/connectors");
});
