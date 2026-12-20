import { expect, test } from "bun:test";
import type { TFunction } from "i18next";
import type { CustomServer, PackageCard } from "../src/api/types";
import { fromServer } from "../src/lib/connected";
import { packageMcpRows } from "../src/lib/package-mcps";

const t = ((key: string) => key) as TFunction;
const owner = "u-editor";
const url = "https://studio.example.com/mcp";
const agents = ["luma", "cadu"].map((handle) => ({ id: `a-${handle}`, handle, ownerUserId: owner }));
const card: PackageCard = {
  kind: "agent_package",
  state: "installed",
  forUserId: owner,
  sourceMessageId: "message",
  fileId: "team",
  version: 1,
  digest: "f".repeat(64),
  name: "Studio",
  description: "",
  agents: agents.map(({ handle }) => ({ handle, name: handle, role: "Editor", appearance: {}, skills: [] })),
  agentIds: agents.map(({ id }) => id),
  totals: { skills: 0, pages: 0, columns: 0, tasks: 0, routines: 0, scripts: 0 },
  schedules: [],
  mcps: [{ url, agents: ["cadu", "luma"], label: "studio.example.com", why: "Choose music." }],
};

const connection = (overrides: Partial<CustomServer> = {}) =>
  fromServer(
    {
      id: "account",
      serverUrl: url,
      ownerUserId: owner,
      label: "Studio",
      authType: "oauth",
      tools: [],
      reviewedAt: null,
      agentIds: ["a-luma", "a-cadu"],
      createdAt: "2026-01-01T00:00:00Z",
      ...overrides,
    },
    [],
  );
const row = (accounts: ReturnType<typeof connection>[], team = agents, user = owner, receipt = card) =>
  packageMcpRows(t, receipt, user, [], accounts, team)[0];

test("only an installed package's sender can connect and a grant follows the original agent ID", () => {
  expect(row([connection()], agents, "u-other")).toMatchObject({ action: null, ready: false });
  expect(row([connection()], agents, owner, { ...card, state: "pending" })).toMatchObject({
    action: null,
    ready: false,
  });
  const renamed = agents.map((a) => (a.handle === "luma" ? { ...a, handle: "luz" } : a));
  expect(row([], renamed)).toMatchObject({
    ids: ["a-cadu", "a-luma"],
    handles: "@cadu · @luz",
    action: "actionCard.connect",
    ready: false,
  });
  for (const change of [{ ownerUserId: "u-other" }, { id: "replacement" }]) {
    const team = agents.map((a) => (a.handle === "luma" ? { ...a, ...change } : a));
    expect(row([connection()], team)).toMatchObject({ action: null, ready: false });
  }
});

test("a team, someone else's account or a different path never satisfies a request", () => {
  const result = row([
    connection({ ownerUserId: null }),
    connection({ ownerUserId: "u-other" }),
    connection({ serverUrl: `${url}/other` }),
  ]);
  expect(result?.item).toBeUndefined();
  expect(result?.action).toBe("actionCard.connect");
  expect(result?.ready).toBe(false);
});

test("the receipt offers permission review for partial grants, reconnection for expired accounts and live status", () => {
  const partial = connection({ id: "partial", agentIds: ["a-luma"] });
  const expired = connection({ status: "needs_reconnect" });
  const unavailable = connection({ toolsError: "offline" });
  expect(row([expired])).toMatchObject({ ready: false, action: "connectors.detail.reconnect" });
  expect(row([unavailable])).toMatchObject({ ready: false, action: "agentPackage.access" });
  expect(row([expired, unavailable, partial])).toMatchObject({
    ready: false,
    action: "agentPackage.access",
    item: { id: "partial" },
  });
  expect(row([partial, connection({ serverUrl: `${url}/` })])).toMatchObject({
    ready: true,
    action: "actionCard.connected",
    item: { id: "account" },
  });
  expect(row([partial])).toMatchObject({ ready: false, action: "agentPackage.access" });
});
