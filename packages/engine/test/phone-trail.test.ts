import { afterEach, describe, expect, test } from "bun:test";
import type { RealtimeEvent } from "@agenteschat/adapters";
import { and, eq, schema } from "@agenteschat/db";
import type { ModelRequest } from "@agenteschat/providers";
import { drainOutbox, postPersonMessage, type ToolSource } from "../src";
import {
  absorbBrowserCall,
  absorbToolData,
  BROWSER_TRAIL_MAX,
  type BrowserTrailStep,
  mergeToolEffects,
  type ToolSideEffects,
} from "../src/run-tools";
import { toolDetail } from "../src/tool-detail";
import { type Fixture, setup } from "./fixtures";

/**
 * A code session's phones (ADR 0215 §18): each phone call is a step of the reply's phone trail (`meta.phone`), stamped
 * with the phone it reached, and the call's line in the chat says which phone (`agent.tool`'s `phoneId`).
 */

let f: Fixture | undefined;
afterEach(async () => {
  await f?.close();
  f = undefined;
});

const PHONE_TOOLS = [
  "phone_install",
  "phone_launch",
  "phone_flow",
  "phone_record",
  "phone_screenshot",
  "phone_repair",
  "phone_logs",
] as const;

describe("toolDetail for the phone tools", () => {
  test("each one names the phone the agent gave, cut and on one line; none without it", () => {
    for (const name of PHONE_TOOLS) {
      expect(toolDetail(name, { phone: "  Pixel\n9  " })).toBe("Pixel 9");
      expect(toolDetail(name, {})).toBeUndefined();
      expect(toolDetail(name, undefined)).toBeUndefined();
      expect(toolDetail(name, { phone: "   " })).toBeUndefined();
      expect(toolDetail(name, { phone: 7 })).toBeUndefined();
    }
    const long = toolDetail("phone_flow", { phone: "x".repeat(200) });
    expect(long?.length).toBe(80);
    expect(long?.endsWith("…")).toBe(true);
  });

  test("by name only: another tool starting with phone_ says nothing", () => {
    expect(toolDetail("phone_lookup", { phone: "Pixel 9" })).toBeUndefined();
  });
});

describe("the phone trail", () => {
  const at = new Date("2026-12-01T12:00:00.000Z");

  test("phone calls join their own trail, with the bridge's prefix too; the browser and desktop keep theirs", () => {
    const t: ToolSideEffects = {};
    absorbBrowserCall(t, { name: "phone_install", input: { phone: "Pixel 9", path: "app.apk" } }, false, at);
    absorbBrowserCall(t, { name: "mcp__agentes__phone_flow", input: { phone: "Pixel 9" } }, true, at);
    absorbBrowserCall(t, { name: "phone_screenshot", input: {} }, false, at);
    absorbBrowserCall(t, { name: "browser_read", input: {} }, false, at);
    absorbBrowserCall(t, { name: "desktop_read", input: {} }, false, at);
    absorbBrowserCall(t, { name: "run_code", input: {} }, false, at);
    expect(t.phone).toEqual([
      { tool: "phone_install", detail: "Pixel 9", at: at.toISOString() },
      { tool: "phone_flow", detail: "Pixel 9", at: at.toISOString(), failed: true },
      { tool: "phone_screenshot", at: at.toISOString() },
    ]);
    expect(t.browser?.map((s) => s.tool)).toEqual(["browser_read"]);
    expect(t.desktop?.map((s) => s.tool)).toEqual(["desktop_read"]);
  });

  test("a call's result stamps the newest phone step with its phone, never one already stamped", () => {
    const t: ToolSideEffects = {};
    // No phone step yet: nothing to stamp.
    absorbToolData(t, { phoneId: "phone-a" });
    expect(t.phone).toBeUndefined();

    absorbBrowserCall(t, { name: "phone_launch", input: { phone: "Pixel 9" } }, false, at);
    absorbToolData(t, { phoneId: "phone-a" });
    expect(t.phone?.[0]?.phoneId).toBe("phone-a");
    // A simulator's start names its phone too but adds no step: the step already stamped keeps its phone.
    absorbToolData(t, { phoneId: "phone-b" });
    expect(t.phone?.[0]?.phoneId).toBe("phone-a");

    absorbBrowserCall(t, { name: "phone_screenshot", input: { phone: "iPhone 17" } }, false, at);
    absorbToolData(t, { phoneId: "phone-b" });
    expect(t.phone?.map((s) => s.phoneId)).toEqual(["phone-a", "phone-b"]);

    // Only a string names a phone.
    absorbBrowserCall(t, { name: "phone_logs", input: {} }, false, at);
    absorbToolData(t, { phoneId: 42 });
    expect(t.phone?.at(-1)?.phoneId).toBeUndefined();
  });

  test("a computer brain's phone calls kept by the bridge join the loop's, and the trail keeps the latest ones", () => {
    const t: ToolSideEffects = {};
    absorbBrowserCall(t, { name: "phone_install", input: {} }, false, at);
    const kept: BrowserTrailStep = { tool: "phone_flow", at: at.toISOString(), phoneId: "phone-a" };
    mergeToolEffects(t, { phone: [kept] });
    expect(t.phone?.map((s) => [s.tool, s.phoneId])).toEqual([
      ["phone_install", undefined],
      ["phone_flow", "phone-a"],
    ]);
    const many = Array.from({ length: BROWSER_TRAIL_MAX + 5 }, (_, i) => ({
      tool: "phone_screenshot",
      detail: `shot ${i}`,
      at: at.toISOString(),
    }));
    mergeToolEffects(t, { phone: many });
    expect(t.phone).toHaveLength(BROWSER_TRAIL_MAX);
    expect(t.phone?.at(-1)?.detail).toBe(`shot ${BROWSER_TRAIL_MAX + 4}`);
  });

  test("only the pass tool's own result ends the run without a reply: a phone flow's `passed` is its test's", () => {
    const flow: ToolSideEffects = {};
    absorbToolData(flow, { phoneId: "phone-a", passed: true });
    absorbToolData(flow, { passed: false });
    absorbToolData(flow, { passed: null });
    expect(flow.passed).toBeUndefined();
    const pass: ToolSideEffects = {};
    absorbToolData(pass, { passed: { reason: "nothing to add" } });
    expect(pass.passed).toEqual({ reason: "nothing to add" });
    const bare: ToolSideEffects = {};
    absorbToolData(bare, { passed: {} });
    expect(bare.passed).toEqual({ reason: "" });
  });
});

test("a run that tested on a phone: its reply carries the phone trail, and the call's line names the phone", async () => {
  const phoneSource: ToolSource = {
    name: "phones",
    tools: async () => [
      {
        name: "phone_flow",
        description: "Run a test flow on a phone.",
        scope: "context:read",
        inputSchema: {
          type: "object",
          properties: { phone: { type: "string" }, flow: { type: "string" } },
          additionalProperties: false,
        },
        execute: async () => ({ content: "The flow passed.", data: { phoneId: "phone-a", passed: true } }),
      },
    ],
  };
  const results = (req: ModelRequest) => (JSON.stringify(req.messages).match(/tool_result/g) ?? []).length;
  f = await setup({
    toolSources: [phoneSource],
    reply: (req) =>
      results(req) === 0
        ? { chunks: [], toolUses: [{ name: "phone_flow", input: { phone: "Pixel 9", flow: "checkout" } }] }
        : { chunks: ["The checkout flow passed on the Pixel."] },
  });
  const fx = f;
  const events: RealtimeEvent[] = fx.listen(fx.general.id);
  await postPersonMessage({ db: fx.db, pubsub: fx.pubsub }, fx.owner.id, fx.org.id, fx.general.id, {
    body: "@dev test the checkout on the phone",
  });
  await drainOutbox(fx.db, fx.handlers);

  // The flow's `passed: true` never stood for `pass`: the reply is posted.
  const replies = await fx.db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.orgId, fx.org.id), eq(schema.messages.authorType, "agent")));
  expect(replies.map((m) => m.body)).toEqual(["The checkout flow passed on the Pixel."]);
  const meta = replies[0]?.meta as { phone?: { steps: BrowserTrailStep[] }; browser?: unknown; desktop?: unknown };
  expect(meta.browser).toBeUndefined();
  expect(meta.desktop).toBeUndefined();
  expect(meta.phone?.steps.map(({ at: _, ...s }) => s)).toEqual([
    { tool: "phone_flow", detail: "Pixel 9", phoneId: "phone-a" },
  ]);
  expect(Number.isNaN(Date.parse(meta.phone?.steps[0]?.at ?? ""))).toBe(false);

  // The call's line: started with the phone's name, and its end names the phone it reached.
  await Bun.sleep(5);
  const tools = events.filter((e) => e.type === "agent.tool") as unknown as {
    tool: string | null;
    detail?: string;
    phoneId?: string;
    toolUseId?: string;
  }[];
  const start = tools.find((e) => e.tool === "phone_flow");
  const end = tools.find((e) => e.tool === null && e.toolUseId === start?.toolUseId);
  expect(start?.detail).toBe("Pixel 9");
  expect(start?.phoneId).toBeUndefined();
  expect(end?.phoneId).toBe("phone-a");
});

test("a call that reached no phone ends with no phone on its line", async () => {
  const source: ToolSource = {
    name: "other",
    tools: async () => [
      {
        name: "lookup_order",
        description: "Look an order up.",
        scope: "context:read",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: async () => ({ content: "Order 12 is paid.", data: { phoneId: 7 } }),
      },
    ],
  };
  const results = (req: ModelRequest) => (JSON.stringify(req.messages).match(/tool_result/g) ?? []).length;
  f = await setup({
    toolSources: [source],
    reply: (req) =>
      results(req) === 0
        ? { chunks: [], toolUses: [{ name: "lookup_order", input: {} }] }
        : { chunks: ["Order 12 is paid."] },
  });
  const fx = f;
  const events: RealtimeEvent[] = fx.listen(fx.general.id);
  await postPersonMessage({ db: fx.db, pubsub: fx.pubsub }, fx.owner.id, fx.org.id, fx.general.id, {
    body: "@dev is order 12 paid?",
  });
  await drainOutbox(fx.db, fx.handlers);
  await Bun.sleep(5);
  const ends = (events.filter((e) => e.type === "agent.tool") as unknown as { tool: string | null }[]).filter(
    (e) => e.tool === null,
  );
  expect(ends.length).toBeGreaterThan(0);
  expect(ends.every((e) => !("phoneId" in e))).toBe(true);
  const [reply] = await fx.db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.orgId, fx.org.id), eq(schema.messages.authorType, "agent")));
  expect((reply?.meta as { phone?: unknown } | undefined)?.phone).toBeUndefined();
});
