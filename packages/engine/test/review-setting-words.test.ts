import { expect, test } from "bun:test";
import { settingWords } from "../src/context/proposal-review";

/**
 * What the agent's review reads of a settings change (ADR 0219): its words became the line people read under the
 * change, so the review reads each setting as people say it, never by its id, an id or a value's JSON.
 */

const names = {
  channel: (id: string | undefined) => (id === "c1" ? "vendas" : undefined),
  person: (id: unknown) => (id === "u1" ? "Ana" : undefined),
  agent: (id: unknown) => (id === "a1" ? "Theo" : undefined),
};

const lines = [
  { field: "channel_add", channelId: "c1", from: null, to: true },
  { field: "channel_remove", channelId: "c1", from: false, to: null },
  { field: "reply_mode", channelId: "c1", from: false, to: true },
  { field: "budget", from: 20_000_000_000, to: null },
  { field: "model", from: "big-1", to: "mid-1" },
  { field: "effort", from: null, to: "high" },
  { field: "ai_account", from: { brain: "api", accountId: null }, to: { brain: "claude", accountId: "x" } },
  { field: "owner", from: null, to: "u1" },
  { field: "audience", from: { mode: "everyone", userIds: [], roleIds: [] }, to: { mode: "owner" } },
  { field: "skill", skillId: "s1", from: false, to: true, label: { to: "deploy" } },
  { field: "name", from: "Bia", to: "Bianca" },
  { field: "look", from: { color: "sky" }, to: { color: "rose" } },
  { field: "group", from: null, to: "Vendas" },
  { field: "reports_to", from: null, to: "a1" },
  { field: "archive", from: false, to: true },
  { field: "delete", from: false, to: true },
] as Parameters<typeof settingWords>[0][];

test("every setting reads in words: a channel, a person and an agent by their names, money in dollars", () => {
  const words = lines.map((l) => settingWords(l, names));
  expect(words.slice(0, 4)).toEqual([
    "Its seat in #vendas: not in it → in it, answering without being mentioned",
    "Its seat in #vendas: in it, answering only when mentioned → not in it",
    "Its seat in #vendas: in it, answering only when mentioned → in it, answering without being mentioned",
    "Monthly budget: $20 a month → the workspace's default",
  ]);
  // A model by its name; one the catalog doesn't know, as it is.
  expect(words).toContain("Model: big-1 → mid-1");
  expect(settingWords({ field: "model", from: "claude-sonnet-5-5", to: "claude-haiku-5-5" }, names)).toBe(
    "Model: Claude Sonnet 5.5 → Claude Haiku 5.5",
  );
  expect(words).toContain("Who is responsible for it: nobody → Ana");
  expect(words).toContain("Who it reports to: nobody → Theo");
  expect(words).toContain('The skill "deploy": turn on');
  expect(words).toContain("Delete it for good");
});

test("no setting's id, id or JSON reaches the review", () => {
  for (const l of lines) {
    const w = settingWords(l, names);
    const id = l.field.includes("_") && w.includes(l.field);
    // No object or list, and no value quoted as JSON writes it ("big-1" → "mid-1"): a skill's name is quoted alone.
    const json = /[{}[\]]/.test(w) || /" →|→ "/.test(w);
    expect({ field: l.field, w, id, json }).toEqual({ field: l.field, w, id: false, json: false });
  }
  // A channel, a person or an agent it can't name reads as one, never by its id.
  const unknown = { channel: () => undefined, person: () => undefined, agent: () => undefined };
  expect(settingWords({ field: "channel_add", channelId: "c9", from: null, to: true }, unknown)).toContain(
    "#a channel",
  );
  expect(settingWords({ field: "owner", from: "u9", to: "u8" }, unknown)).toBe(
    "Who is responsible for it: a person → a person",
  );
});
