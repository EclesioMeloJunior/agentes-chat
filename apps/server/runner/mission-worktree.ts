import { spawn, spawnSync } from "node:child_process";
import type { EventEmitter } from "node:events";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type {
  AgentScope,
  MachineErrorCode,
  MachineReplies,
  MissionWorktreeEnsured,
  MissionWorktreeRequest,
  WorktreeSaved,
} from "@agenteschat/adapters/machine-protocol";
import { RunnerError } from "./errors";
import { CONFIG_LIST_ARGS, HARDENED_GIT_ARGS, unsafeConfigMessage, unsafeRepoConfig } from "./git-guard";
import { isInside, normalizeRequestPath, resolveInWorkspace } from "./paths";
import { KeyedQueue } from "./queue";

/**
 * `mission.worktree` (protocol 14, ADR 0044): the mission's one worktree and
 * branch. The runner's own git in the agent's folder (like `git.sync`), so
 * no "commands" switch; `ensure` is new work and is refused while paused
 * (`handlers.ts`). Setup (installs) is never run here: `ensure` only says
 * what to run (`setupCommand`) and the server starts it as a shell task.
 *
 * A code session's worktree is one too (ADR 0215): `ensure` may start its
 * branch at the remote's default-branch tip (`startFrom`, §3), and `remove`
 * may first keep what wasn't committed in it (`save`, §17). Calls for one
 * worktree folder run one after another (`worktreeLines`).
 */

/** Each git command of an `ensure` / `remove` (a checkout of a big repository takes a while). */
const GIT_TIMEOUT_MS = 5 * 60_000;
/** `agentes.json` limits: entries in `copy`, each path's and `setup`'s length. */
const PROJECT_COPY_MAX = 100;
const PROJECT_PATH_MAX = 300;
const PROJECT_SETUP_MAX = 2000;
const SHA = /^[0-9a-f]{7,64}$/;

export interface GitResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** Runs git with an argv (no shell) and a deadline. Never throws on git's own failure. */
export function git(
  cwd: string,
  args: string[],
  opts: { env?: Record<string, string>; timeoutMs?: number } = {},
): Promise<GitResult> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn("git", args, {
        cwd,
        env: { ...process.env, ...(opts.env ?? {}), GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (err) {
      resolve({ code: null, stdout: "", stderr: err instanceof Error ? err.message : String(err), timedOut: false });
      return;
    }
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const keep = (s: string, add: string) => (s.length > 64_000 ? s.slice(-32_000) : s) + add;
    child.stdout?.on("data", (d: Buffer) => {
      stdout = keep(stdout, d.toString("utf8"));
    });
    child.stderr?.on("data", (d: Buffer) => {
      stderr = keep(stderr, d.toString("utf8"));
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGKILL");
      } catch {}
    }, opts.timeoutMs ?? GIT_TIMEOUT_MS);
    let settled = false;
    const done = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    };
    const events = child as unknown as EventEmitter;
    events.on("error", (err: NodeJS.ErrnoException) => {
      stderr = keep(stderr, err.code === "ENOENT" ? "git is not installed" : err.message);
      done(null);
    });
    events.on("close", (code: number | null) => done(code));
  });
}

/**
 * The runner's own git in a mission's repository, with `HARDENED_GIT_ARGS` (no hooks, no
 * fsmonitor: `git-guard.ts`). `git` itself stays as it is for a task's end-of-item commit,
 * which runs with the "commands" switch and runs the repository's hooks on purpose.
 */
const safeGit = (cwd: string, args: string[], env?: Record<string, string>) =>
  git(cwd, [...HARDENED_GIT_ARGS, ...args], env ? { env } : {});

/**
 * Refuses a repository (or worktree) whose own config holds a key that can run a program (`git-guard.ts`), with
 * `code` (`save_failed` where what wasn't committed was to be kept first: nothing is removed then).
 */
async function refuseUnsafeConfig(dir: string, code: MachineErrorCode = "bad_request") {
  const listed = await safeGit(dir, CONFIG_LIST_ARGS);
  if (listed.code !== 0) {
    throw new RunnerError(code, gitWhy(listed, "git couldn't read the repository's config"));
  }
  const key = unsafeRepoConfig(listed.stdout);
  if (key) throw new RunnerError(code, unsafeConfigMessage(key));
}

/** git's last meaningful line, for people. */
export function gitWhy(run: GitResult, fallback: string) {
  if (run.timedOut) return "git took too long";
  const lines = `${run.stderr}\n${run.stdout}`
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const fatal = lines.filter((l) => /^(fatal|error):/i.test(l));
  return ((fatal.at(-1) ?? lines.at(-1) ?? fallback) || fallback).slice(0, 500);
}

const out = (r: GitResult) => (r.code === 0 ? r.stdout.trim() : "");

/** `agentes.json` at the repository root, as far as it makes sense (bad shapes are ignored, never fatal). */
export interface ProjectConfig {
  copy?: string[];
  /** `""`: nothing to run. */
  setup?: string;
}

export function readProjectConfig(dir: string): ProjectConfig {
  let raw: unknown;
  try {
    const file = path.join(dir, "agentes.json");
    if (!lstatSync(file).isFile()) return {};
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {};
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const v = raw as Record<string, unknown>;
  const config: ProjectConfig = {};
  if (Array.isArray(v.copy)) {
    config.copy = v.copy
      .filter((p): p is string => typeof p === "string" && p.trim() !== "" && p.length <= PROJECT_PATH_MAX)
      .slice(0, PROJECT_COPY_MAX);
  }
  if (typeof v.setup === "string" && v.setup.length <= PROJECT_SETUP_MAX) config.setup = v.setup.trim();
  return config;
}

/** What prepares a folder: `agentes.json` `setup`, else the install for the root lockfile; null for nothing. */
export function setupCommandFor(dir: string, config: ProjectConfig = readProjectConfig(dir)): string | null {
  if (config.setup !== undefined) return config.setup || null;
  const has = (f: string) => existsSync(path.join(dir, f));
  if (has("bun.lock") || has("bun.lockb")) return "bun install";
  if (has("pnpm-lock.yaml")) return "pnpm install --frozen-lockfile";
  if (has("package-lock.json")) return "npm ci";
  if (has("yarn.lock")) return "yarn install --frozen-lockfile";
  return null;
}

/** A branch name git accepts, or a clear refusal. */
async function checkBranch(cwd: string, branch: unknown): Promise<string> {
  const b = typeof branch === "string" ? branch.trim() : "";
  if (!b || b.length > 200 || b.startsWith("-")) throw new RunnerError("bad_request", `Invalid branch name ${b}`);
  const r = await safeGit(cwd, ["check-ref-format", "--branch", b]);
  if (r.code !== 0) throw new RunnerError("bad_request", `Invalid branch name ${b}`);
  return b;
}

/**
 * The repository at `repo` (relative to the agent's folder): its top level,
 * which must be inside the agent's folder (a folder that only sits inside a
 * bigger repository, such as a workspace kept in git, is not one). Its config
 * is checked (`refuseUnsafeConfig`, refused with `unsafe`).
 */
async function repoRoot(folder: string, repo: unknown, unsafe: MachineErrorCode = "bad_request"): Promise<string> {
  const resolved = await resolveInWorkspace(folder, typeof repo === "string" ? repo : "");
  if (!resolved.exists) throw new RunnerError("not_found", `The folder ${String(repo)} doesn't exist`);
  const top = await safeGit(resolved.abs, ["rev-parse", "--show-toplevel"]);
  if (top.code === null && /not installed/.test(top.stderr)) {
    throw new RunnerError("bad_request", "git is not installed on this computer");
  }
  const root = out(top);
  if (!root) {
    // Truly no git here: the server lets the mission work in the folder itself.
    if (/not a git repository/i.test(top.stderr)) throw new RunnerError("not_git", "not a git repository");
    throw new RunnerError("bad_request", gitWhy(top, "git couldn't read the repository"));
  }
  let real = "";
  try {
    real = realpathSync(root);
  } catch {}
  if (!real || !isInside(folder, real)) {
    // Inside a bigger repository (a workspace kept in git): never "no git", the person's checkout is not ours.
    throw new RunnerError(
      "outside_workspace",
      `${String(repo) || "The folder"} is inside a git repository that starts outside the agent's folder`,
    );
  }
  await refuseUnsafeConfig(real, unsafe);
  return real;
}

/** The worktree's folder: inside the agent's folder, never the folder or the repository itself. */
async function worktreeTarget(folder: string, root: string, input: unknown): Promise<string> {
  const resolved = await resolveInWorkspace(folder, typeof input === "string" ? input : "");
  if (resolved.rel === "" || resolved.abs === root) {
    throw new RunnerError("bad_request", "The mission's folder must be a folder of its own");
  }
  return resolved.abs;
}

const branchExists = async (root: string, branch: string) =>
  (await safeGit(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])).code === 0;

/** The branch checked out in `dir` ("" when detached). */
const currentBranch = async (dir: string) => out(await safeGit(dir, ["symbolic-ref", "--short", "-q", "HEAD"]));

const commonDir = async (dir: string) => {
  const r = out(await safeGit(dir, ["rev-parse", "--git-common-dir"]));
  try {
    return r ? realpathSync(path.resolve(dir, r)) : "";
  } catch {
    return "";
  }
};

/** Whether `target` (a real path) is a worktree of `root`'s repository: its own top level, on that git dir. */
async function isWorktreeOf(root: string, target: string): Promise<boolean> {
  const top = out(await safeGit(target, ["rev-parse", "--show-toplevel"]));
  let topReal = "";
  try {
    topReal = top ? realpathSync(top) : "";
  } catch {}
  return topReal === target && (await commonDir(target)) === (await commonDir(root));
}

/** Where the last fetch left the remote's branches. */
const REMOTE_BRANCHES = "refs/remotes/origin/";

/**
 * The tip of the remote's default branch as the last fetch left it (ADR 0215 §3): the branch `origin/HEAD` names and
 * its commit. Null when the repository has no `origin/HEAD`, it names no branch git takes, or that branch has no
 * commit here.
 */
export async function remoteDefaultTip(root: string): Promise<{ branch: string; sha: string } | null> {
  // Its full name: `--short` answers `remotes/origin/…` when a local branch is also called `origin/…`.
  const head = out(await safeGit(root, ["symbolic-ref", "-q", "refs/remotes/origin/HEAD"]));
  const branch = head.startsWith(REMOTE_BRANCHES) ? head.slice(REMOTE_BRANCHES.length) : "";
  if (!branch || branch.length > 200 || branch.startsWith("-")) return null;
  // Taken as it is, never expanded (`@{-1}` names the branch checked out before).
  if (out(await safeGit(root, ["check-ref-format", "--branch", branch])) !== branch) return null;
  const sha = out(await safeGit(root, ["rev-parse", "--verify", "-q", `${REMOTE_BRANCHES}${branch}^{commit}`]));
  return SHA.test(sha) ? { branch, sha } : null;
}

/**
 * `git worktree add` of a new `branch` at `sha` (the remote's tip, ADR 0215 §3). False when it failed (a partial
 * clone that can't fetch that commit's files now), with what the add left undone: the branch it made before its
 * checkout failed and an empty folder (neither was there before), so an add from the checkout can follow.
 */
async function addAtTip(root: string, branch: string, target: string, sha: string): Promise<boolean> {
  mkdirSync(path.dirname(target), { recursive: true });
  if ((await safeGit(root, ["worktree", "add", "-b", branch, target, sha])).code === 0) return true;
  try {
    if (readdirSync(target).length === 0) rmdirSync(target);
  } catch {}
  await safeGit(root, ["worktree", "prune"]);
  if (await branchExists(root, branch)) await safeGit(root, ["branch", "-D", branch]);
  return false;
}

/** Where a worktree lists the files `ensure` copied into it (in its own git dir, so per worktree). */
const COPIED_LIST = "agentes-copied";

/** The worktree's own git dir (`.git/worktrees/<name>` for a linked worktree); "" outside git. */
async function ownGitDir(dir: string) {
  const r = out(await safeGit(dir, ["rev-parse", "--git-dir"]));
  return r ? path.resolve(dir, r) : "";
}

/** The files `ensure` copied into the worktree at `dir` (none outside a mission's worktree). */
export async function copiedFiles(dir: string): Promise<string[]> {
  const gitDir = await ownGitDir(dir);
  if (!gitDir) return [];
  try {
    return readFileSync(path.join(gitDir, COPIED_LIST), "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * The pathspecs of an end-of-item commit in `dir`: the whole tree but the
 * files `ensure` copied that git doesn't ignore already (a `.env` it would
 * show as untracked; naming an ignored one makes `git add` fail). Empty when
 * there is none (the plain `git add -A`).
 */
export async function commitPathspecs(dir: string): Promise<string[]> {
  const copied = await copiedFiles(dir);
  if (!copied.length) return [];
  const top = out(await safeGit(dir, ["rev-parse", "--show-toplevel"])) || dir;
  const ignored = new Set(
    (await safeGit(top, ["check-ignore", "--", ...copied])).stdout
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
  );
  const shown = copied.filter((p) => !ignored.has(p));
  return shown.length ? [":/", ...shown.map((p) => `:(top,exclude,literal)${p}`)] : [];
}

/**
 * Copies the files git ignores from the repository into the new worktree:
 * `agentes.json` `copy`, else the `.env*` files at the root. Only regular
 * files git doesn't track, whose real path stays inside the repository; never
 * over a file the worktree already has. What was copied is listed in the
 * worktree's own git dir (never the repository's shared `info/exclude`,
 * which would hide them in the person's checkout too), and the end-of-item
 * commit leaves those paths out (`commitPathspecs`). Returns what was copied.
 */
async function copyIgnored(root: string, target: string, config: ProjectConfig): Promise<string[]> {
  let wanted: string[];
  if (config.copy) {
    wanted = config.copy.flatMap((p) => {
      try {
        const rel = normalizeRequestPath(p);
        return rel ? [rel] : [];
      } catch {
        return [];
      }
    });
  } else {
    try {
      wanted = readdirSync(root)
        .filter((n) => n.startsWith(".env"))
        .sort();
    } catch {
      wanted = [];
    }
    // By default only what git ignores: an agent's own `git add -A` can't take it either.
    if (wanted.length) {
      const ignored = new Set(
        (await safeGit(root, ["check-ignore", "--", ...wanted])).stdout
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean),
      );
      wanted = wanted.filter((n) => ignored.has(n));
    }
  }
  const copied: string[] = [];
  for (const rel of [...new Set(wanted)]) {
    const source = path.join(root, ...rel.split("/"));
    try {
      if (!isInside(root, realpathSync(source))) continue;
      if (!lstatSync(source).isFile()) continue;
    } catch {
      continue;
    }
    if (out(await safeGit(root, ["ls-files", "--", rel]))) continue;
    const dest = path.join(target, ...rel.split("/"));
    if (existsSync(dest)) continue;
    try {
      mkdirSync(path.dirname(dest), { recursive: true });
      // A folder on the way that is a link out of the worktree: skip.
      if (!isInside(realpathSync(target), realpathSync(path.dirname(dest)))) continue;
      copyFileSync(source, dest);
    } catch {
      continue;
    }
    copied.push(rel);
  }
  const gitDir = copied.length ? await ownGitDir(target) : "";
  if (gitDir) {
    try {
      writeFileSync(path.join(gitDir, COPIED_LIST), `${copied.join("\n")}\n`);
    } catch {
      // Best effort: without the list a commit could take a copied file the repository doesn't ignore.
    }
  }
  return copied;
}

/**
 * Adds a pattern to the repository's `info/exclude` (never committed, never
 * shown as untracked; shared by all its worktrees). Best effort.
 */
export function excludeLocally(cwd: string, pattern: string) {
  const gitDir = spawnSync("git", ["rev-parse", "--git-common-dir"], { cwd, encoding: "utf8", windowsHide: true });
  if (gitDir.error || gitDir.status !== 0) return;
  const exclude = path.join(path.resolve(cwd, gitDir.stdout.trim()), "info", "exclude");
  try {
    const current = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
    if (!current.split("\n").includes(pattern)) {
      mkdirSync(path.dirname(exclude), { recursive: true });
      writeFileSync(exclude, `${current}${current && !current.endsWith("\n") ? "\n" : ""}${pattern}\n`);
    }
  } catch {
    // only cosmetic
  }
}

/**
 * `ensure`: the worktree at `path` on `branch`, there already, added again from its branch, or a new branch made at
 * the checkout's HEAD. With `startFrom: "remote"` (`WORKTREE_START_PROTOCOL`, ADR 0215 §3) a new branch starts at the
 * remote's default-branch tip instead, and `startedFrom` answers where it did start.
 */
export async function ensureMissionWorktree(
  folder: string,
  req: Extract<MissionWorktreeRequest, { action: "ensure" }>,
): Promise<MissionWorktreeEnsured> {
  const root = await repoRoot(folder, req.repo);
  const branch = await checkBranch(root, req.branch);
  const target = await worktreeTarget(folder, root, req.path);
  const baseSha = typeof req.baseSha === "string" && SHA.test(req.baseSha.trim()) ? req.baseSha.trim() : undefined;
  if (req.baseSha !== undefined && !baseSha) throw new RunnerError("bad_request", "baseSha is not a commit id");
  if (req.startFrom !== undefined && req.startFrom !== "remote") {
    throw new RunnerError("bad_request", `Unknown startFrom ${String(req.startFrom).slice(0, 40)}`);
  }
  const relPath = path.relative(folder, target).split(path.sep).join("/");
  const repoBranch = await currentBranch(root);
  excludeLocally(root, ".worktrees/");
  excludeLocally(root, ".agentes/");

  let created = false;
  let newBase: string | undefined;
  let baseBranch = repoBranch;
  // `startFrom` (ADR 0215 §3) counts for a branch made now, and for one made by an ensure whose answer was lost (below).
  let startedFrom: MissionWorktreeEnsured["startedFrom"];
  if (existsSync(target)) {
    // An empty folder left behind (a crash before the checkout) counts as gone.
    let empty = false;
    try {
      empty = lstatSync(target).isDirectory() && readdirSync(target).length === 0;
    } catch {}
    if (empty) rmdirSync(target);
  }
  if (existsSync(target)) {
    if (!(await isWorktreeOf(root, target))) {
      throw new RunnerError("bad_request", `${relPath} exists and is not a worktree of this repository`);
    }
    const on = await currentBranch(target);
    if (on !== branch) {
      throw new RunnerError("bad_request", `${relPath} is on ${on || "a detached HEAD"}, not on ${branch}`);
    }
  } else if (await branchExists(root, branch)) {
    // The folder is gone, the work is not: add it again from the branch.
    await safeGit(root, ["worktree", "prune"]);
    mkdirSync(path.dirname(target), { recursive: true });
    const add = await safeGit(root, ["worktree", "add", target, branch]);
    if (add.code !== 0) throw new RunnerError("bad_request", `git worktree add failed: ${gitWhy(add, "unknown")}`);
    created = true;
  } else if (baseSha) {
    throw new RunnerError("branch_missing", `Neither ${relPath} nor the branch ${branch} exists any more`);
  } else {
    // A code session's new branch starts at the newest code the remote had at the last fetch (ADR 0215 §3); when that
    // can't be read or used here, at the checkout's branch, as every branch did before.
    const tip = req.startFrom === "remote" ? await remoteDefaultTip(root) : null;
    if (tip && (await addAtTip(root, branch, target, tip.sha))) {
      newBase = tip.sha;
      baseBranch = tip.branch;
      startedFrom = "remote";
    } else {
      const head = out(await safeGit(root, ["rev-parse", "--verify", "-q", "HEAD^{commit}"]));
      if (!head) throw new RunnerError("bad_request", "The repository has no commits yet");
      mkdirSync(path.dirname(target), { recursive: true });
      const add = await safeGit(root, ["worktree", "add", "-b", branch, target, head]);
      if (add.code !== 0) throw new RunnerError("bad_request", `git worktree add failed: ${gitWhy(add, "unknown")}`);
      newBase = head;
      if (req.startFrom === "remote") startedFrom = "checkout";
    }
    created = true;
  }

  // Asked again with no base known yet, the ensure whose answer was lost made this branch, at the remote's tip or at the
  // checkout: its base is where it leaves the nearer of the two lines, so the remote's newer commits never read as the
  // session's changes (ADR 0215 §3).
  if (newBase === undefined && !baseSha && req.startFrom === "remote") {
    const tip = await remoteDefaultTip(root);
    const fromRemote = tip ? out(await safeGit(root, ["merge-base", `${REMOTE_BRANCHES}${tip.branch}`, branch])) : "";
    if (tip && SHA.test(fromRemote)) {
      const fromCheckout = repoBranch ? out(await safeGit(root, ["merge-base", repoBranch, branch])) : "";
      const remoteNearer =
        !fromCheckout || (await safeGit(root, ["merge-base", "--is-ancestor", fromCheckout, fromRemote])).code === 0;
      if (remoteNearer) {
        newBase = fromRemote;
        baseBranch = tip.branch;
        startedFrom = "remote";
      }
    }
  }

  // A worktree may have config of its own (`extensions.worktreeConfig`): the same check before `status`.
  await refuseUnsafeConfig(target);
  // The project's own file wins from the branch; the person's copy (not committed yet) otherwise.
  const config = existsSync(path.join(target, "agentes.json")) ? readProjectConfig(target) : readProjectConfig(root);
  const copied = created ? await copyIgnored(root, target, config) : [];
  const specs = await commitPathspecs(target);
  const dirty = out(await safeGit(target, ["status", "--porcelain", ...(specs.length ? ["--", ...specs] : [])])) !== "";
  // An existing branch: the base the server gave, else where it left the repository's branch.
  const reportedBase =
    newBase ?? baseSha ?? (repoBranch ? out(await safeGit(root, ["merge-base", repoBranch, branch])) : "");
  return {
    path: relPath,
    branch,
    baseBranch,
    baseSha: reportedBase,
    created,
    dirty,
    setupCommand: setupCommandFor(target, config),
    copied,
    ...(startedFrom ? { startedFrom } : {}),
  };
}

/** Where `remove`'s `save` may keep work (ADR 0215 §17): under `refs/agentes/`, in characters every ref takes. */
const SAVE_REF = /^refs\/agentes\/[A-Za-z0-9._/-]{1,200}$/;
/** The longest message `save` keeps its commit with. */
const SAVE_MESSAGE_MAX = 2000;
/** The index `save` builds its commit in, in the worktree's own git dir: never the worktree's own index. */
const SAVE_INDEX = "agentes-save-index";

/** `remove`'s `save`, checked: a ref under `refs/agentes/` that git takes, and a commit message. */
async function checkSave(root: string, save: unknown): Promise<{ ref: string; message: string }> {
  const asked = (typeof save === "object" && save !== null ? save : {}) as Record<string, unknown>;
  const ref = typeof asked.ref === "string" ? asked.ref : "";
  if (!SAVE_REF.test(ref) || (await safeGit(root, ["check-ref-format", ref])).code !== 0) {
    throw new RunnerError("bad_request", `save.ref must be a ref under refs/agentes/, not ${ref.slice(0, 220)}`);
  }
  const message = typeof asked.message === "string" ? asked.message : "";
  if (!message.trim() || message.length > SAVE_MESSAGE_MAX || message.includes("\0")) {
    throw new RunnerError("bad_request", `save.message must be a message of ${SAVE_MESSAGE_MAX} characters at most`);
  }
  return { ref, message };
}

/** How many files the commit `sha` changes from its parent (0 when git can't say). */
async function filesChanged(cwd: string, sha: string): Promise<number> {
  // Counted by git: a big snapshot's file names run past the output `git` keeps, so counting them here comes out low.
  const stat = out(await safeGit(cwd, ["diff-tree", "-r", "--shortstat", "--no-commit-id", sha]));
  return Number(/(\d+) files? changed/.exec(stat)?.[1] ?? 0);
}

/** The commit `ref` keeps already (an earlier `save` made it) and the files it changes; null when there is none. */
async function keptOn(root: string, ref: string): Promise<WorktreeSaved | null> {
  const sha = out(await safeGit(root, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]));
  return SHA.test(sha) ? { sha, files: await filesChanged(root, sha) } : null;
}

/** Deletes `save`'s own index and its lock (best effort): a runner stopped midway may have left them. */
function dropSaveIndex(index: string) {
  for (const file of [index, `${index}.lock`]) {
    try {
      rmSync(file, { force: true });
    } catch {}
  }
}

/**
 * Keeps what wasn't committed in the worktree at `target` (ADR 0215 §17): tracked changes, staged or not, and the
 * untracked files git doesn't ignore, never the files `ensure` copied in (`commitPathspecs`) nor what is uncommitted
 * inside a submodule, as one commit on top of its HEAD, kept on `save.ref` and never pushed. Nothing else moves: its
 * branch, its index and its files stay as they were (the commit is built in an index of its own, `SAVE_INDEX`). Null
 * when there is nothing to keep. Any failure is `save_failed`, and then the worktree is left alone.
 */
async function saveUncommitted(
  root: string,
  target: string,
  save: { ref: string; message: string },
  agent: AgentScope | undefined,
): Promise<WorktreeSaved | null> {
  const failed = (why: string) => new RunnerError("save_failed", why);
  if (!(await isWorktreeOf(root, target))) throw failed("the folder is no longer a worktree of this repository");
  // Its own config too (`extensions.worktreeConfig`): checked before git reads its files, as `ensure` does.
  await refuseUnsafeConfig(target, "save_failed");
  const specs = await commitPathspecs(target);
  const only = specs.length ? ["--", ...specs] : [];
  const status = await safeGit(target, [
    "--no-optional-locks",
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
    "--ignore-submodules=dirty",
    ...only,
  ]);
  if (status.code !== 0) throw failed(gitWhy(status, "git status failed"));
  if (!status.stdout.replaceAll("\0", "").trim()) return null;
  const gitDir = await ownGitDir(target);
  if (!gitDir) throw failed("git couldn't find the worktree's own git folder");
  const index = path.join(gitDir, SAVE_INDEX);
  const env = { GIT_INDEX_FILE: index };
  const run = async (args: string[], what: string) => {
    const r = await safeGit(target, args, env);
    if (r.code !== 0) throw failed(gitWhy(r, `${what} failed`));
    return r.stdout.trim();
  };
  dropSaveIndex(index);
  try {
    const head = out(await safeGit(target, ["rev-parse", "--verify", "-q", "HEAD^{commit}"]));
    if (!SHA.test(head)) throw failed("the worktree's branch has no commit to keep the work on");
    // From the worktree's own index, so git reads again only the files that changed; HEAD's when it has none.
    const own = path.join(gitDir, "index");
    if (existsSync(own)) copyFileSync(own, index);
    else await run(["read-tree", head], "git read-tree");
    await run(["add", "-A", ...only], "git add");
    const tree = await run(["write-tree"], "git write-tree");
    // Whoever the repository names (a code session names its agent there), else the agent by its handle: only the
    // keys git has no value for.
    const handle = (agent?.handle ?? "").replace(/[^a-zA-Z0-9_-]/g, "") || "agent";
    const author: string[] = [];
    if (!out(await safeGit(target, ["config", "user.name"]))) author.push("-c", `user.name=${handle}`);
    if (!out(await safeGit(target, ["config", "user.email"]))) author.push("-c", `user.email=${handle}@agents.local`);
    // Never signed: the commit is only kept here, and a signing program could wait for a passphrase.
    const commit = ["commit-tree", "-p", head, "--no-gpg-sign", "-m", save.message, tree];
    const sha = await run([...author, ...commit], "git commit-tree");
    if (!SHA.test(sha)) throw failed("git commit-tree answered no commit");
    // Made only where nothing is yet: work kept on a ref is never replaced.
    await run(["update-ref", save.ref, sha, ""], "git update-ref");
    return { sha, files: await filesChanged(target, sha) };
  } catch (err) {
    if (err instanceof RunnerError && err.code === "save_failed") throw err;
    throw failed(err instanceof Error ? err.message : String(err));
  } finally {
    dropSaveIndex(index);
  }
}

/**
 * `remove`: the worktree's folder goes (`git worktree remove --force`), its branch stays unless `deleteBranch`.
 *
 * With `save` (`WORKTREE_SAVE_PROTOCOL`, ADR 0215 §17), what wasn't committed is kept first (`saveUncommitted`) and
 * answered in `saved`; when it can't be, `save_failed` and nothing is removed. Asked again for a worktree whose work
 * is already on the ref (an earlier call kept it, and its remove didn't end or its answer was lost), it answers that
 * commit and keeps nothing again: what a remove stopped partway left behind never replaces the work. A folder already
 * gone answers the ref's commit too, or null when nothing was kept.
 */
export async function removeMissionWorktree(
  folder: string,
  req: Extract<MissionWorktreeRequest, { action: "remove" }>,
  agent?: AgentScope,
): Promise<MachineReplies["mission.worktree"]> {
  const root = await repoRoot(folder, req.repo, req.save === undefined ? "bad_request" : "save_failed");
  const branch = await checkBranch(root, req.branch);
  const target = await worktreeTarget(folder, root, req.path);
  const save = req.save === undefined ? null : await checkSave(root, req.save);
  let removed = false;
  let saved: WorktreeSaved | null = null;
  if (existsSync(target)) {
    if (save) saved = (await keptOn(root, save.ref)) ?? (await saveUncommitted(root, target, save, agent));
    const rm = await safeGit(root, ["worktree", "remove", "--force", target]);
    if (rm.code !== 0) throw new RunnerError("bad_request", `git worktree remove failed: ${gitWhy(rm, "unknown")}`);
    removed = true;
  } else if (save) {
    saved = await keptOn(root, save.ref);
  }
  await safeGit(root, ["worktree", "prune"]);
  if (req.deleteBranch === true && (await branchExists(root, branch))) {
    const del = await safeGit(root, ["branch", "-D", branch]);
    if (del.code !== 0) throw new RunnerError("bad_request", `git branch -D failed: ${gitWhy(del, "unknown")}`);
  }
  return save ? { removed, saved } : { removed };
}

/**
 * `mission.worktree` calls, one at a time per worktree folder (`lineKey`): a close's save and remove, a retry of it
 * the server asked meanwhile, and an `ensure` never work on one worktree at once (ADR 0215 §17).
 */
const worktreeLines = new KeyedQueue();

/** The worktree folder a request names, as its line's key (the request itself checks the path where it acts). */
function lineKey(folder: string, input: unknown): string {
  try {
    return path.join(folder, normalizeRequestPath(typeof input === "string" ? input : ""));
  } catch {
    return folder;
  }
}

/**
 * `op: "mission.worktree"` for the agent's folder (a real path), one call at a time per worktree folder
 * (`worktreeLines`). `agent`: whom `save`'s commit is by where the repository names no author.
 */
export async function missionWorktree(
  folder: string,
  req: MissionWorktreeRequest,
  agent?: AgentScope,
): Promise<MachineReplies["mission.worktree"]> {
  if (req.action !== "ensure" && req.action !== "remove") {
    throw new RunnerError(
      "bad_request",
      `Unknown mission.worktree action ${String((req as { action?: unknown }).action)}`,
    );
  }
  return worktreeLines.run<MachineReplies["mission.worktree"]>(lineKey(folder, req.path), () =>
    req.action === "ensure" ? ensureMissionWorktree(folder, req) : removeMissionWorktree(folder, req, agent),
  );
}
