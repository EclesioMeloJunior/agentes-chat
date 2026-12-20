import { describe, expect, test } from "bun:test";
import {
  isTerminalGroup,
  isTerminalId,
  MACHINE_OPS,
  MACHINE_PROTOCOL_VERSION,
  OWN_TERMINAL_GROUP,
  parseMissionWorktreeEnsured,
  parseTerminalList,
  parseWorktreeSaved,
  STREAM_LIMITS,
  TERMINAL_FULL_CODES,
  TERMINAL_GROUP_PROTOCOL,
  TERMINALS_MACHINE_FULL,
  TERMINALS_OWN_FULL,
  TERMINALS_SESSION_FULL,
  WORKTREE_SAVE_PROTOCOL,
  WORKTREE_START_PROTOCOL,
} from "../src/machine-protocol";

/**
 * Code sessions on the wire (ADR 0215 §3, §4, §17): a worktree started from the remote's default-branch tip, what
 * wasn't committed kept when it is removed, and terminals counted and listed per session group.
 */

const SHA = "0123456789abcdef0123456789abcdef01234567";
const SESSION = "0193f6b4-1111-7000-8000-000000000001";

describe("protocol 107", () => {
  test("the worktree's start, its save on close and terminal groups all come with it", () => {
    expect(WORKTREE_START_PROTOCOL).toBe(107);
    expect(WORKTREE_SAVE_PROTOCOL).toBe(107);
    expect(TERMINAL_GROUP_PROTOCOL).toBe(107);
    expect(MACHINE_PROTOCOL_VERSION).toBeGreaterThanOrEqual(107);
    expect(MACHINE_OPS).toContain("terminal.list");
    expect(MACHINE_OPS).toContain("terminal.end");
  });

  test("a session's terminals have a cap of their own, and each full cap its own code", () => {
    expect(STREAM_LIMITS.terminalsPerSession).toBe(3);
    expect(STREAM_LIMITS.terminalsPerSession).toBeLessThanOrEqual(STREAM_LIMITS.terminalsPerMachine);
    expect([...TERMINAL_FULL_CODES]).toEqual([TERMINALS_SESSION_FULL, TERMINALS_OWN_FULL, TERMINALS_MACHINE_FULL]);
    expect(TERMINAL_FULL_CODES).toEqual(["terminals_session_full", "terminals_own_full", "terminals_machine_full"]);
  });
});

describe("parseMissionWorktreeEnsured", () => {
  const ensured = { path: ".worktrees/c-1", branch: "agentes/dev/x", baseBranch: "main", baseSha: SHA, created: true };

  test("keeps where the branch started, only when it is one of its two values", () => {
    expect(parseMissionWorktreeEnsured({ ...ensured, startedFrom: "remote" })?.startedFrom).toBe("remote");
    expect(parseMissionWorktreeEnsured({ ...ensured, startedFrom: "checkout" })?.startedFrom).toBe("checkout");
    const odd = parseMissionWorktreeEnsured({ ...ensured, startedFrom: "origin" });
    expect(odd).not.toBeNull();
    expect(odd && "startedFrom" in odd).toBe(false);
    // An older runner says nothing about it: no key at all.
    const older = parseMissionWorktreeEnsured(ensured);
    expect(older && "startedFrom" in older).toBe(false);
    expect(older).toMatchObject({ path: ".worktrees/c-1", baseBranch: "main", baseSha: SHA });
  });

  test("an answer that isn't one is null", () => {
    expect(parseMissionWorktreeEnsured({ ...ensured, created: "yes", startedFrom: "remote" })).toBeNull();
    expect(parseMissionWorktreeEnsured(null)).toBeNull();
  });
});

describe("parseWorktreeSaved", () => {
  test("the commit that keeps what wasn't committed, and how many files it changes", () => {
    expect(parseWorktreeSaved({ removed: true, saved: { sha: SHA, files: 3 } })).toEqual({ sha: SHA, files: 3 });
    expect(parseWorktreeSaved({ saved: { sha: "abc1234", files: 0 } })).toEqual({ sha: "abc1234", files: 0 });
  });

  test("a count that isn't one reads as 0", () => {
    expect(parseWorktreeSaved({ saved: { sha: SHA } })).toEqual({ sha: SHA, files: 0 });
    expect(parseWorktreeSaved({ saved: { sha: SHA, files: -2 } })).toEqual({ sha: SHA, files: 0 });
    expect(parseWorktreeSaved({ saved: { sha: SHA, files: 1.5 } })).toEqual({ sha: SHA, files: 0 });
    expect(parseWorktreeSaved({ saved: { sha: SHA, files: "4" } })).toEqual({ sha: SHA, files: 0 });
  });

  test("nothing kept, an older runner's answer or junk: null", () => {
    expect(parseWorktreeSaved({ removed: true, saved: null })).toBeNull();
    expect(parseWorktreeSaved({ removed: true })).toBeNull();
    expect(parseWorktreeSaved({ saved: { sha: "not-a-sha", files: 1 } })).toBeNull();
    expect(parseWorktreeSaved({ saved: { sha: SHA.toUpperCase(), files: 1 } })).toBeNull();
    expect(parseWorktreeSaved({ saved: "abc1234" })).toBeNull();
    expect(parseWorktreeSaved(null)).toBeNull();
    expect(parseWorktreeSaved("saved")).toBeNull();
  });
});

describe("terminal groups", () => {
  test("a group is the agent's own folder or a session's id", () => {
    expect(OWN_TERMINAL_GROUP).toBe("own");
    expect(isTerminalGroup(OWN_TERMINAL_GROUP)).toBe(true);
    expect(isTerminalGroup(SESSION)).toBe(true);
    expect(isTerminalGroup(SESSION.toUpperCase())).toBe(true);
    for (const bad of ["OWN", "", "session", `${SESSION}x`, 7, null, undefined])
      expect(isTerminalGroup(bad)).toBe(false);
  });

  test("a terminal's id is 12 characters of base64url", () => {
    expect(isTerminalId("AbC123_-xYz0")).toBe(true);
    for (const bad of ["AbC123_-xYz", "AbC123_-xYz01", "AbC123_.xYz0", "AbC123 -xYz0", 123456789012, null])
      expect(isTerminalId(bad)).toBe(false);
  });
});

describe("parseTerminalList", () => {
  const row = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    label: "1",
    keep: null,
    openedAt: 1_700_000_000_000,
    watched: false,
    ...extra,
  });
  const list = (terminals: unknown[], extra: Record<string, unknown> = {}) => ({
    terminals,
    max: 3,
    computer: { open: 2, max: 10 },
    ...extra,
  });

  test("a group's terminals, its cap and the computer's count", () => {
    const keep = "user_ana-terminal-1";
    expect(
      parseTerminalList(list([row("AAAAAAAAAAA1", { watched: true }), row("AAAAAAAAAAA2", { label: " 2 ", keep })])),
    ).toEqual({
      terminals: [
        { id: "AAAAAAAAAAA1", label: "1", keep: null, openedAt: 1_700_000_000_000, watched: true },
        { id: "AAAAAAAAAAA2", label: "2", keep, openedAt: 1_700_000_000_000, watched: false },
      ],
      max: 3,
      computer: { open: 2, max: 10 },
    });
  });

  test("a row that isn't one, or repeats an id, is dropped", () => {
    const parsed = parseTerminalList(
      list([
        row("AAAAAAAAAAA1"),
        row("AAAAAAAAAAA1", { label: "again" }),
        row("short"),
        row("AAAAAAAAAAA3", { label: "   " }),
        row("AAAAAAAAAAA4", { label: 4 }),
        row("AAAAAAAAAAA5", { openedAt: -1 }),
        row("AAAAAAAAAAA6", { openedAt: "now" }),
        row("AAAAAAAAAAA7", { keep: "a b" }),
        row("AAAAAAAAAAA8", { watched: "yes" }),
        "AAAAAAAAAAA9",
        null,
      ]),
    );
    expect(parsed?.terminals.map((t) => t.id)).toEqual(["AAAAAAAAAAA1", "AAAAAAAAAAA8"]);
    // Only `true` is watched.
    expect(parsed?.terminals[1]?.watched).toBe(false);
  });

  test("at most 50 rows, and a label cut to fit", () => {
    const many = Array.from({ length: 80 }, (_, i) =>
      row(`T${String(i).padStart(11, "0")}`, { label: "x".repeat(99) }),
    );
    const parsed = parseTerminalList(list(many));
    expect(parsed?.terminals).toHaveLength(50);
    expect(parsed?.terminals[0]?.label).toBe("x".repeat(40));
  });

  test("an answer that isn't one is null", () => {
    expect(parseTerminalList(null)).toBeNull();
    expect(parseTerminalList({ terminals: "none", max: 3, computer: { open: 0, max: 10 } })).toBeNull();
    expect(parseTerminalList(list([], { computer: null }))).toBeNull();
    expect(parseTerminalList(list([], { max: -1 }))).toBeNull();
    expect(parseTerminalList(list([], { max: 2.5 }))).toBeNull();
    expect(parseTerminalList(list([], { computer: { open: 2, max: 5000 } }))).toBeNull();
    expect(parseTerminalList(list([], { computer: { open: "2", max: 10 } }))).toBeNull();
  });
});
