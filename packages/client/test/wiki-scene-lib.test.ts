import { describe, expect, test } from "bun:test";
import type { WikiGraph } from "../src/api/types";
import { buildWikiScene, DEFAULT_WIKI_VIEW, SCENE_FOLDERS, wikiViewOf } from "../src/lib/wiki-scene";

const node = (slug: string, folder: string, extra: Partial<WikiGraph["nodes"][number]> = {}) => ({
  slug,
  title: slug,
  folder,
  tags: [],
  ...extra,
});
const agents = [
  { id: "a1", name: "Nora", color: "rose" },
  { id: "a2", name: "Atlas" },
];

describe("wiki view choice", () => {
  test("the brain until the person picks another, then the last one", () => {
    expect(DEFAULT_WIKI_VIEW).toBe("brain");
    expect(wikiViewOf(undefined)).toBe("brain");
    expect(wikiViewOf({})).toBe("brain");
    expect(wikiViewOf({ wikiView: "shelves" })).toBe("shelves");
    expect(wikiViewOf({ wikiView: "nope" as never })).toBe("brain");
  });
});

describe("buildWikiScene", () => {
  const graph: WikiGraph = {
    nodes: [
      node("handbook", "Company", { updatedAt: "2026-12-15T10:00:00.000Z", editorAgentId: "a1" }),
      node("values", "Company/Culture"),
      node("roadmap", "Product", { updatedAt: "2026-12-15T09:00:00.000Z", editorAgentId: "a2" }),
      node("loose", ""),
    ],
    edges: [
      { from: "handbook", to: "values" },
      { from: "values", to: "handbook" },
      { from: "handbook", to: "roadmap" },
      { from: "handbook", to: "missing" },
    ],
    reads: [{ agentId: "a2", slug: "values", at: "2026-12-15T11:00:00.000Z" }],
  };

  test("top folders, root pages as the other folder, links once each way", () => {
    const s = buildWikiScene(graph, agents, { otherLabel: "Other" });
    expect(s.folders.map((f) => [f.name, f.count])).toEqual([
      ["Company", 2],
      ["Product", 1],
      ["Other", 1],
    ]);
    expect(new Set(s.folders.map((f) => f.color)).size).toBe(3);
    const at = (slug: string) => s.pages.findIndex((p) => p.slug === slug);
    expect(s.pages[at("handbook")]?.links.map((i) => s.pages[i]?.slug).sort()).toEqual(["roadmap", "values"]);
    expect(s.pages[at("handbook")]?.hub).toBe(true);
    expect(s.hidden).toBe(0);
  });

  test("agents stand at their newest read or edit; the feed is newest first; an old edit is not live", () => {
    const now = Date.parse("2026-12-15T12:00:00.000Z");
    expect(buildWikiScene(graph, agents, { otherLabel: "Other", now: now + 8 * 86_400_000 }).events).toEqual([]);
    const s = buildWikiScene(graph, agents, { otherLabel: "Other", now });
    expect(s.events.map((e) => [e.agentId, s.pages[e.page]?.slug, e.kind])).toEqual([
      ["a2", "values", "read"],
      ["a1", "handbook", "edited"],
      ["a2", "roadmap", "edited"],
    ]);
    expect(s.agents.map((a) => [a.name, s.pages[a.page]?.slug])).toEqual([
      ["Atlas", "values"],
      ["Nora", "handbook"],
    ]);
  });

  test("an agent missing from the directory and an older server's graph add nothing", () => {
    const s = buildWikiScene({ nodes: [node("x", "A")], edges: [] }, [], { otherLabel: "Other" });
    expect(s.events).toEqual([]);
    expect(s.agents).toEqual([]);
    expect(s.pages[0]?.editedAt).toBe(0);
  });

  test("a big wiki keeps the most linked pages and folds small folders into one", () => {
    const many: WikiGraph = {
      nodes: Array.from({ length: 30 }, (_, i) => node(`p${i}`, `F${i % 10}`)),
      edges: Array.from({ length: 29 }, (_, i) => ({ from: "p0", to: `p${i + 1}` })),
    };
    const s = buildWikiScene(many, agents, { otherLabel: "Other", maxPages: 12 });
    expect(s.pages).toHaveLength(12);
    expect(s.hidden).toBe(18);
    expect(s.pages.some((p) => p.slug === "p0")).toBe(true);
    expect(s.folders.length).toBe(SCENE_FOLDERS + 1);
    expect(s.folders.reduce((n, f) => n + f.count, 0)).toBe(12);
  });
});
