import type { ToolContext } from "./tools/types";

/**
 * The one rule for a path a tool takes in a code session (ADR 0215 §3). A relative path is read in the session's
 * worktree when the call runs on the session's computer; a path written in full stays as given; on another computer
 * (a phone's host elsewhere, a named `computer`) it stays in the agent's folder there. While the session's own agent
 * has no place (`unavailable`: its worktree is being prepared, is gone, or is on a computer it left), a relative path
 * is refused with those words, never read in the agent's own folder instead. A leaf that imports only the tool
 * context's type, so every tool that takes a path (code, devices, browser, desktop, skills, secrets) shares it.
 */

type SessionTool = Pick<ToolContext, "codeSession">;

/** A path written in full on macOS, Linux or Windows (`~/…` too), as `isAbsoluteMachinePath` reads it. */
const FULL_PATH = /^(\/|~\/|~$|[A-Za-z]:[\\/])/;

/**
 * Where a call works on computer `on`: the session's worktree (relative to the agent's folder) when the call runs on
 * the session's computer; null anywhere else and outside a session, where it works in the agent's own folder.
 */
export function sessionFolder(ctx: SessionTool, on: { machineId: string | null }): string | null {
  const place = ctx.codeSession?.place;
  return place && place.machineId === on.machineId ? place.cwd : null;
}

/**
 * `path`, relative to the agent's folder, in `folder`, a session's worktree: joined to it, never climbing out (`..` is
 * refused); the folder itself and a path already under it stay as they are, and an empty path is the folder. Without a
 * folder, the path as given. A path written in full is the caller's to keep before this join (`toolPath`'s full-path
 * branch, `sessionPathOn`): `~/x` or `C:/x` arriving here is read as relative, and stays in the worktree.
 */
export function inSessionFolder(path: string, folder?: string | null): string {
  if (!folder) return path;
  const parts = path
    .replace(/\\/g, "/")
    .split("/")
    .filter((p) => p !== "" && p !== ".");
  if (parts.includes("..")) throw new Error(`invalid path: ${path}`);
  const inside = parts.join("/");
  if (!inside) return folder;
  return inside === folder || inside.startsWith(`${folder}/`) ? inside : `${folder}/${inside}`;
}

/** A path as a tool prints it back: relative to `folder` when it is inside it, so the agent can pass it again. */
export function shownPath(path: string, folder?: string | null): string {
  if (!folder) return path;
  if (path === folder) return "";
  return path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path;
}

/**
 * A path for a tool that reaches computer `machineId` on its own, outside the code tools' sandbox (a phone's host, the
 * browser, the desktop): in the session's worktree when that is the session's computer. Outside a session, on another
 * computer and written in full, it stays as given; while the session's own agent has no place, a relative path throws
 * the session's `unavailable` words.
 */
export function sessionPathOn(ctx: SessionTool, machineId: string, path: string): string {
  const session = ctx.codeSession;
  if (!session || FULL_PATH.test(path)) return path;
  if (!session.place) {
    if (session.unavailable) throw new Error(session.unavailable);
    return path;
  }
  return inSessionFolder(path, sessionFolder(ctx, { machineId }));
}
