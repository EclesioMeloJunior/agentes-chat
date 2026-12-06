import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { agentWorkspace } from "../../runner/paths";
import { removeDirs, tempDir } from "./helpers";

/**
 * One person's seats of the right hand become one folder on a one-user computer (ADR 0175, addendum of 2026-12-04):
 * the request names the folder (`agent.folder`) and the seats whose folders move into it (`agent.mergeFolders`).
 */

const dirs: string[] = [];
afterEach(() => removeDirs(dirs));

const AGENT = "0193aaaa-bbbb-7ccc-8ddd-eeeeffff0000";
const SEAT = "5eat0001-1111-4111-8111-111111111111";
const REMOVED = "5aed0002-2222-4222-8222-222222222222";
const SHARED = "54a30004-4444-4444-8444-444444444444";
const OTHER = "07e40003-3333-4333-8333-333333333333";

function workspace() {
  const ws = tempDir("ws-");
  dirs.push(ws);
  const put = (rel: string, text: string) => {
    mkdirSync(path.dirname(path.join(ws, rel)), { recursive: true });
    writeFileSync(path.join(ws, rel), text);
  };
  return { ws, put, read: (rel: string) => readFileSync(path.join(ws, rel), "utf8") };
}

const seatOf = (id: string, mergeFolders: string[] = [], mergeNotes?: string[]) => ({
  id,
  handle: "lodi",
  folder: AGENT,
  mergeFolders,
  ...(mergeNotes ? { mergeNotes } : {}),
});

test("a seat's request works in the agent's folder, with the same person's seats moved in once", async () => {
  const { ws, put, read } = workspace();
  put("lodi-0193aaaa/MEMORY.md", "the agent's notes");
  put("lodi-0193aaaa/memory/log/2026-12-03.md", "morning\n");
  put("lodi-5eat0001/MEMORY.md", "notes from the DM");
  put("lodi-5eat0001/memory/log/2026-12-03.md", "evening\n");
  put("lodi-5eat0001/memory/log/2026-12-04.md", "next day\n");
  put("lodi-5eat0001/drafts/plan.md", "a plan");
  put("lodi-5aed0002/report.csv", "a,b");
  put("lodi-5aed0002/drafts/plan.md", "a plan");
  put("lodi-07e40003/MEMORY.md", "another person's notes");

  const folder = await agentWorkspace(ws, seatOf(SEAT, [SEAT, REMOVED]));
  expect(path.basename(folder)).toBe("lodi-0193aaaa");
  // Nothing overwritten: a taken name keeps both, a day file is appended to, the same bytes are kept once.
  expect(read("lodi-0193aaaa/MEMORY.md")).toBe("the agent's notes");
  expect(read("lodi-0193aaaa/MEMORY.from-5eat0001.md")).toBe("notes from the DM");
  expect(read("lodi-0193aaaa/memory/log/2026-12-03.md")).toBe("morning\n\nevening\n");
  expect(read("lodi-0193aaaa/memory/log/2026-12-04.md")).toBe("next day\n");
  expect(read("lodi-0193aaaa/report.csv")).toBe("a,b");
  expect(readdirSync(path.join(ws, "lodi-0193aaaa", "drafts"))).toEqual(["plan.md"]);
  // The seats' folders are gone; another person's is never touched.
  expect(existsSync(path.join(ws, "lodi-5eat0001"))).toBe(false);
  expect(existsSync(path.join(ws, "lodi-5aed0002"))).toBe(false);
  expect(read("lodi-07e40003/MEMORY.md")).toBe("another person's notes");

  // Run again, it finds nothing to move and changes nothing.
  const before = readdirSync(folder, { recursive: true }).sort();
  expect(await agentWorkspace(ws, seatOf(SEAT, [SEAT, REMOVED]))).toBe(folder);
  expect(readdirSync(folder, { recursive: true }).sort()).toEqual(before);
  expect(read("lodi-0193aaaa/memory/log/2026-12-03.md")).toBe("morning\n\nevening\n");
});

test("a clash with a name already kept from that seat gets the next free one", async () => {
  const { ws, put, read } = workspace();
  put("lodi-0193aaaa/notes.md", "one");
  put("lodi-0193aaaa/notes.from-5eat0001.md", "two");
  put("lodi-5eat0001/notes.md", "three");
  await agentWorkspace(ws, seatOf(SEAT, [SEAT]));
  expect(read("lodi-0193aaaa/notes.md")).toBe("one");
  expect(read("lodi-0193aaaa/notes.from-5eat0001.md")).toBe("two");
  expect(read("lodi-0193aaaa/notes.from-5eat0001-2.md")).toBe("three");
});

test("without a folder from the server, each seat keeps its own and nothing moves", async () => {
  const { ws, put, read } = workspace();
  put("lodi-5eat0001/MEMORY.md", "mine");
  put("lodi-07e40003/MEMORY.md", "theirs");
  const folder = await agentWorkspace(ws, { id: OTHER, handle: "lodi" });
  expect(path.basename(folder)).toBe("lodi-07e40003");
  expect(read("lodi-5eat0001/MEMORY.md")).toBe("mine");
  expect(read("lodi-07e40003/MEMORY.md")).toBe("theirs");
});

test("a browser profile is never mixed file by file: the live seat's stays whole, the other's beside it", async () => {
  const { ws, put, read } = workspace();
  put("lodi-5eat0001/.agentes/browser/Default/Cookies", "live seat");
  put("lodi-5eat0001/.agentes/browser/Local State", "live");
  put("lodi-5aed0002/.agentes/browser/Default/Cookies", "removed seat");
  put("lodi-5aed0002/.agentes/browser/Default/History", "old");
  await agentWorkspace(ws, seatOf(SEAT, [SEAT, REMOVED]));
  expect(read("lodi-0193aaaa/.agentes/browser/Default/Cookies")).toBe("live seat");
  expect(existsSync(path.join(ws, "lodi-0193aaaa/.agentes/browser/Default/History"))).toBe(false);
  expect(read("lodi-0193aaaa/.agentes/browser.from-5aed0002/Default/Cookies")).toBe("removed seat");
  expect(read("lodi-0193aaaa/.agentes/browser.from-5aed0002/Default/History")).toBe("old");
});

test("the shared seat's notes move in once, and the rest of its folder stays where it is", async () => {
  const { ws, put, read } = workspace();
  put("lodi-0193aaaa/memory/log/2026-12-03.md", "dm\n");
  put("lodi-54a30004/memory/log/2026-12-03.md", "routine\n");
  put("lodi-54a30004/MEMORY.md", "routine notes");
  put("lodi-54a30004/.agentes/browser/Default/Cookies", "shared");
  put("lodi-54a30004/report.csv", "a,b");
  put("lodi-07e40003/MEMORY.md", "another person's notes");
  await agentWorkspace(ws, seatOf(SEAT, [SEAT], [SHARED]));
  expect(read("lodi-0193aaaa/memory/log/2026-12-03.md")).toBe("dm\n\nroutine\n");
  expect(read("lodi-0193aaaa/MEMORY.md")).toBe("routine notes");
  expect(read("lodi-54a30004/report.csv")).toBe("a,b");
  expect(read("lodi-54a30004/.agentes/browser/Default/Cookies")).toBe("shared");
  expect(existsSync(path.join(ws, "lodi-54a30004/memory"))).toBe(false);
  expect(existsSync(path.join(ws, "lodi-0193aaaa/report.csv"))).toBe(false);
  expect(read("lodi-07e40003/MEMORY.md")).toBe("another person's notes");
  // Again, nothing is left to move.
  await agentWorkspace(ws, seatOf(SEAT, [SEAT], [SHARED]));
  expect(read("lodi-0193aaaa/memory/log/2026-12-03.md")).toBe("dm\n\nroutine\n");
});
