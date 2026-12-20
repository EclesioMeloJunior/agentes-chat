import { afterEach, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { CodeSession } from "@agenteschat/client";
import { cleanup } from "@testing-library/react";
import { GitPane } from "@/components/code/CodeGit";
import { ADA_ID, createFakeApi, seedState } from "./fake-api";
import { renderPage, settle, showIn } from "./render";

/*
 * The Git tab says where the worktree started (ADR 0215 §1, §3) only when that wasn't the remote's newest: the remote
 * as the computer last read it, or the computer's own branch, whose commits a pull request would carry too. The base's
 * commit shows by its first 7 characters.
 */

afterEach(cleanup);

const session = (baseFrom: CodeSession["baseFrom"], baseBranch: string | null = "main"): CodeSession => ({
  id: "cs-1",
  channelId: "ch-code-1",
  rootId: "m-code-root-1",
  title: "Fix the login form",
  repo: "acme/web",
  branch: "agentes/ada/login-1a2b",
  baseBranch,
  baseFrom,
  agentId: ADA_ID,
  machineId: null,
  worktree: { state: "ready", error: null, errorCode: null },
  local: false,
  pr: null,
  stat: { files: 0, added: 0, removed: 0, at: null },
  plan: null,
  work: "idle",
  createdBy: null,
  createdAt: "2026-12-01T09:00:00Z",
  lastAt: "2026-12-01T10:00:00Z",
});

/** The Git tab of `s`, its log's base as `base` (the branch and the commit the worktree started from). */
async function startedLine(s: CodeSession, base: { branch: string | null; sha: string | null }) {
  const api = createFakeApi(seedState());
  api.code.gitLog = async () => ({ branch: s.branch, base, changes: [], changesMore: false, commits: [], more: false });
  const page = await renderPage(<GitPane session={s} onOpen={() => {}} />, { api, org: true });
  await showIn(page.services, "en");
  await settle(4);
  const line = document.querySelector(".code-vcs__started")?.textContent ?? null;
  cleanup();
  return line;
}

const SHA = "3f9c2a7b81d04e55";

test("started from the remote as the computer last read it", async () => {
  expect(await startedLine(session("remote_cached"), { branch: "develop", sha: SHA })).toBe(
    "Started from develop as it was the last time the computer reached the remote (3f9c2a7).",
  );
});

test("started from the computer's own branch: a warning about what a PR would carry", async () => {
  expect(await startedLine(session("checkout"), { branch: "main", sha: SHA })).toBe(
    "Started from this computer's main branch (3f9c2a7), not the newest on the remote. Before the PR, check that only this session's commits are on it.",
  );
});

test("the log not naming its base branch: the session's base, else main", async () => {
  expect(await startedLine(session("checkout", "release"), { branch: null, sha: SHA })).toContain(
    "this computer's release branch (3f9c2a7)",
  );
  expect(await startedLine(session("checkout", null), { branch: null, sha: SHA })).toContain(
    "this computer's main branch (3f9c2a7)",
  );
});

test("no line from the remote's newest, from an older server, or before the base's commit is known", async () => {
  expect(await startedLine(session("remote"), { branch: "main", sha: SHA })).toBeNull();
  expect(await startedLine(session(null), { branch: "main", sha: SHA })).toBeNull();
  expect(await startedLine(session("checkout"), { branch: "main", sha: null })).toBeNull();
});
