import type { GitHubRoutineFilter, RoutineEvent } from "../api/types";

/**
 * A GitHub pull request routine's filters in the form (web and phone): the engine's defaults
 * (packages/engine/src/git/github-routines.ts), and what typed text holds for each list.
 */

export const GITHUB_PR_EVENTS: readonly RoutineEvent[] = [
  "github.pr_opened",
  "github.pr_updated",
  "github.pr_comment",
  "github.pr_closed",
];
export const isGitHubPrEvent = (event: RoutineEvent) => GITHUB_PR_EVENTS.includes(event);

export const DEFAULT_GITHUB_FILTER: GitHubRoutineFilter = {
  repos: [],
  byOurAgents: false,
  prAuthors: [],
  commentAuthors: [],
  paths: [],
  ignorePaths: [],
  sameRepoOnly: true,
  maxRunsPerPr: 5,
};
export const MAX_RUNS_PER_PR = 50;

/** A routine's filter, or the defaults. */
export const githubFilterOf = (filter?: Partial<GitHubRoutineFilter> | null): GitHubRoutineFilter => ({
  ...DEFAULT_GITHUB_FILTER,
  ...filter,
});

export const sameGitHubFilter = (a: GitHubRoutineFilter, b: GitHubRoutineFilter) =>
  JSON.stringify(githubFilterOf(a)) === JSON.stringify(githubFilterOf(b));

const parts = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((p) => p.trim())
    .filter(Boolean);
const split = (text: string, ok: (p: string) => boolean, clean: (p: string) => string = (p) => p) => {
  const all = parts(text).map(clean);
  return { valid: all.filter(ok), invalid: all.filter((p) => !ok(p)) };
};

const REPO = /^[A-Za-z0-9_.-]{1,100}\/(?:\*|[A-Za-z0-9_.-]{1,100})$/;
/** Typed text → `owner/name` and `owner/*` (a GitHub address works too). */
export const splitRepos = (text: string) =>
  split(
    text,
    (p) => REPO.test(p),
    (p) => p.replace(/^https?:\/\/github\.com\//i, "").replace(/(?:\.git)?\/?$/, ""),
  );

const LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}(?:\[bot\])?$/;
/** Typed text → GitHub usernames (an @ in front is dropped). */
export const splitLogins = (text: string) =>
  split(
    text,
    (p) => LOGIN.test(p),
    (p) => p.replace(/^@/, ""),
  );

/** Typed text → file patterns (`src/**`, `*.md`, `docs/`). */
export const splitPaths = (text: string) => split(text, (p) => p.length <= 200);

/** "Runs per pull request a day" as typed: a whole number from 1 to `MAX_RUNS_PER_PR`, else null. */
export function runsPerPrOf(text: string): number | null {
  const n = Number(text.trim());
  return Number.isInteger(n) && n >= 1 && n <= MAX_RUNS_PER_PR ? n : null;
}
