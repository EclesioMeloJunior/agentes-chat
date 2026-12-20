import { describe, expect, test } from "bun:test";
import { inSessionFolder, sessionFolder, sessionPathOn, shownPath } from "../src/session-paths";

/**
 * The one rule for a path a tool takes in a code session (ADR 0215 §3): relative paths in the session's worktree on its
 * computer, full paths as given, another computer's paths in the agent's folder there, and no place: refused.
 */

const MAC = "0193f6b4-1111-7000-8000-00000000000a";
const BOX = "0193f6b4-1111-7000-8000-00000000000b";
const WORKTREE = ".worktrees/c-1a2b3c4d";
const placed = { codeSession: { place: { machineId: MAC, cwd: WORKTREE } } };
const PREPARING = "This session's worktree is still being prepared on your computer: nothing can run or change yet.";
const preparing = { codeSession: { place: null, unavailable: PREPARING } };

describe("sessionFolder", () => {
  test("the worktree on the session's computer; nothing on another one or outside a session", () => {
    expect(sessionFolder(placed, { machineId: MAC })).toBe(WORKTREE);
    expect(sessionFolder(placed, { machineId: BOX })).toBeNull();
    expect(sessionFolder(placed, { machineId: null })).toBeNull();
    expect(sessionFolder({}, { machineId: MAC })).toBeNull();
    expect(sessionFolder(preparing, { machineId: MAC })).toBeNull();
  });
});

describe("inSessionFolder", () => {
  test("a relative path lands inside the folder", () => {
    expect(inSessionFolder("src/a.ts", WORKTREE)).toBe(`${WORKTREE}/src/a.ts`);
    expect(inSessionFolder("./src//a.ts", WORKTREE)).toBe(`${WORKTREE}/src/a.ts`);
    expect(inSessionFolder("src\\win\\a.ts", WORKTREE)).toBe(`${WORKTREE}/src/win/a.ts`);
  });

  test("the folder itself, and a path already under it, stay as they are; an empty path is the folder", () => {
    expect(inSessionFolder(WORKTREE, WORKTREE)).toBe(WORKTREE);
    expect(inSessionFolder(`${WORKTREE}/src/a.ts`, WORKTREE)).toBe(`${WORKTREE}/src/a.ts`);
    expect(inSessionFolder("", WORKTREE)).toBe(WORKTREE);
    expect(inSessionFolder(".", WORKTREE)).toBe(WORKTREE);
  });

  test("never climbs out of it", () => {
    expect(() => inSessionFolder("../other/a.ts", WORKTREE)).toThrow("invalid path");
    expect(() => inSessionFolder("src/../../a.ts", WORKTREE)).toThrow("invalid path");
    expect(() => inSessionFolder("src\\..\\..\\a.ts", WORKTREE)).toThrow("invalid path");
  });

  test("a path that only looks absolute is read relative: the caller keeps full paths before this join", () => {
    expect(inSessionFolder("/etc/hosts", WORKTREE)).toBe(`${WORKTREE}/etc/hosts`);
    expect(inSessionFolder("~/notes.md", WORKTREE)).toBe(`${WORKTREE}/~/notes.md`);
  });

  test("without a folder, the path as given", () => {
    expect(inSessionFolder("../a.ts", null)).toBe("../a.ts");
    expect(inSessionFolder("src/a.ts")).toBe("src/a.ts");
  });
});

describe("shownPath", () => {
  test("relative to the folder when inside it, so the agent can pass it again", () => {
    expect(shownPath(`${WORKTREE}/src/a.ts`, WORKTREE)).toBe("src/a.ts");
    expect(shownPath(WORKTREE, WORKTREE)).toBe("");
    // A sibling whose name starts like the folder is not inside it.
    expect(shownPath(`${WORKTREE}x/a.ts`, WORKTREE)).toBe(`${WORKTREE}x/a.ts`);
    expect(shownPath("notes.md", WORKTREE)).toBe("notes.md");
    expect(shownPath("notes.md", null)).toBe("notes.md");
  });
});

describe("sessionPathOn", () => {
  test("in the worktree on the session's computer", () => {
    expect(sessionPathOn(placed, MAC, "build/app.apk")).toBe(`${WORKTREE}/build/app.apk`);
    expect(sessionPathOn(placed, MAC, `${WORKTREE}/build/app.apk`)).toBe(`${WORKTREE}/build/app.apk`);
  });

  test("a '..' that climbs out of the worktree is refused", () => {
    expect(() => sessionPathOn(placed, MAC, "../secrets.txt")).toThrow("invalid path");
  });

  test("written in full, on macOS, Linux or Windows, it stays as given", () => {
    for (const full of ["/Users/ana/app.apk", "~/app.apk", "~", "C:\\builds\\app.apk", "d:/app.apk"])
      expect(sessionPathOn(placed, MAC, full)).toBe(full);
    expect(sessionPathOn(preparing, MAC, "/Users/ana/app.apk")).toBe("/Users/ana/app.apk");
  });

  test("on another computer, and outside a session, it stays in the agent's folder there", () => {
    expect(sessionPathOn(placed, BOX, "build/app.apk")).toBe("build/app.apk");
    expect(sessionPathOn({}, MAC, "build/app.apk")).toBe("build/app.apk");
    // An agent called in has no place and no `unavailable`: its own folder.
    expect(sessionPathOn({ codeSession: { place: null } }, MAC, "build/app.apk")).toBe("build/app.apk");
  });

  test("while the session's own agent has no place, a relative path throws the session's words", () => {
    expect(() => sessionPathOn(preparing, MAC, "build/app.apk")).toThrow(PREPARING);
    expect(() => sessionPathOn(preparing, BOX, "build/app.apk")).toThrow(PREPARING);
  });
});
