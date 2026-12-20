import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  type AgentScope,
  type MachineReplies,
  type MissionWorktreeEnsured,
  parseWorktreeSaved,
  type WorktreeSaved,
} from "@agenteschat/adapters/machine-protocol";
import { describeRequest, handleRequest } from "../../runner/handlers";
import { missionWorktree, remoteDefaultTip } from "../../runner/mission-worktree";
import { agentWorkspace } from "../../runner/paths";
import { errorCode, removeDirs, tempDir } from "./helpers";

/**
 * A code session's worktree on the computer (ADR 0215): its branch may start at the remote's default-branch tip
 * (`startFrom`, §3), and closing it may first keep what wasn't committed in it on a ref of its own (`save`, §17).
 */

const dirs: string[] = [];
afterEach(() => removeDirs(dirs));

const posix = process.platform !== "win32";
const hasGit = spawnSync("git", ["--version"]).status === 0;
const AGENT = { id: "0193aaaa-bbbb-7ccc-8ddd-eeeeffff0000", handle: "dev" };
const BRANCH = "agentes/dev/fix-login-1a2b";
const WT = ".worktrees/c-1a2b3c4d";
const REF = "refs/agentes/sessions/0193aaaa-0000-7000-8000-000000000001/saved";
const SAVE = { ref: REF, message: "Kept when the code session closed" };

const run = (cwd: string, ...args: string[]) => {
  const r = spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
};
/** A git command that may fail: its output, or "" when it did. */
const tryOut = (cwd: string, ...args: string[]) =>
  spawnSync("git", args, { cwd, encoding: "utf8" }).stdout?.trim() ?? "";

/**
 * An agent folder with `repos/app`, a clone of a remote whose default branch is `main`. The checkout is on `feature`,
 * one commit (`b.txt`) past where it left `main` (`first`); the remote's `main` moved on since (`remote.txt`), and the
 * clone fetched it. `.env.local` is ignored and copied into each new worktree.
 */
async function world() {
  const ws = tempDir("ws-");
  const up = tempDir("up-");
  dirs.push(ws, up);
  const seed = path.join(up, "seed");
  const bare = path.join(up, "app.git");
  run(up, "init", "-q", "-b", "main", seed);
  writeFileSync(path.join(seed, "README.md"), "hi\n");
  writeFileSync(path.join(seed, ".gitignore"), ".env.local\nnode_modules/\n");
  writeFileSync(path.join(seed, ".env.example"), "KEY=\n");
  run(seed, "add", ".");
  run(seed, "commit", "-qm", "first");
  const first = run(seed, "rev-parse", "HEAD");
  run(up, "clone", "-q", "--bare", seed, bare);
  const folder = await agentWorkspace(ws, AGENT);
  const repo = path.join(folder, "repos", "app");
  mkdirSync(path.dirname(repo), { recursive: true });
  run(path.dirname(repo), "clone", "-q", bare, repo);
  run(repo, "config", "user.email", "dev@agents.agentes.chat");
  run(repo, "config", "user.name", "Dev (agentes)");
  run(repo, "checkout", "-q", "-b", "feature");
  writeFileSync(path.join(repo, "b.txt"), "local\n");
  run(repo, "add", "b.txt");
  run(repo, "commit", "-qm", "local work");
  const local = run(repo, "rev-parse", "HEAD");
  writeFileSync(path.join(seed, "remote.txt"), "newer\n");
  run(seed, "add", "remote.txt");
  run(seed, "commit", "-qm", "newer on the remote");
  run(seed, "push", "-q", bare, "main");
  run(repo, "fetch", "-q", "origin");
  const remote = run(repo, "rev-parse", "refs/remotes/origin/main");
  writeFileSync(path.join(repo, ".env.local"), "LOCAL=1\n");
  return { ws, folder, repo, first, local, remote, wt: path.join(folder, WT) };
}

type Extra = { path?: string; branch?: string; baseSha?: string; startFrom?: unknown };
const ensure = (folder: string, extra: Extra = {}) =>
  missionWorktree(folder, {
    action: "ensure",
    repo: "repos/app",
    path: extra.path ?? WT,
    branch: extra.branch ?? BRANCH,
    ...(extra.baseSha ? { baseSha: extra.baseSha } : {}),
    ...(extra.startFrom !== undefined ? { startFrom: extra.startFrom as "remote" } : {}),
  }) as Promise<MissionWorktreeEnsured>;

type Removed = MachineReplies["mission.worktree"];
/** `agent`: whom the kept commit is by where the repository names nobody (null: no agent at all). */
const remove = (folder: string, save?: unknown, agent: AgentScope | null = AGENT): Promise<Removed> =>
  missionWorktree(
    folder,
    {
      action: "remove",
      repo: "repos/app",
      path: WT,
      branch: BRANCH,
      ...(save !== undefined ? { save: save as { ref: string; message: string } } : {}),
    },
    agent ?? undefined,
  );

test.skipIf(!posix || !hasGit)(
  "the remote's default-branch tip: origin/HEAD's branch and commit, read by its full name; none, or a name git refuses, is null",
  async () => {
    const { repo, remote } = await world();
    expect(await remoteDefaultTip(repo)).toEqual({ branch: "main", sha: remote });
    // A local branch called like the remote's: still the remote's own.
    run(repo, "branch", "origin/main", "feature");
    expect(await remoteDefaultTip(repo)).toEqual({ branch: "main", sha: remote });

    const headFile = path.join(repo, ".git", "refs", "remotes", "origin", "HEAD");
    // A name git takes as an option, or one it would expand: never read.
    writeFileSync(path.join(repo, ".git", "refs", "remotes", "origin", "-bad"), `${remote}\n`);
    writeFileSync(headFile, "ref: refs/remotes/origin/-bad\n");
    expect(await remoteDefaultTip(repo)).toBeNull();
    writeFileSync(headFile, "ref: refs/remotes/origin/@{-1}\n");
    expect(await remoteDefaultTip(repo)).toBeNull();
    rmSync(path.join(repo, ".git", "refs", "remotes", "origin", "-bad"));
    // A branch the last fetch didn't leave here.
    writeFileSync(headFile, "ref: refs/remotes/origin/gone\n");
    expect(await remoteDefaultTip(repo)).toBeNull();
    // No origin/HEAD at all.
    rmSync(headFile);
    expect(await remoteDefaultTip(repo)).toBeNull();
    run(repo, "remote", "set-head", "origin", "main");
    expect(await remoteDefaultTip(repo)).toEqual({ branch: "main", sha: remote });
  },
);

test.skipIf(!posix || !hasGit)(
  "startFrom remote: a new branch starts at the remote's tip, says so, and is read back that way when asked again",
  async () => {
    const { folder, repo, first, local, remote, wt } = await world();
    const made = await ensure(folder, { startFrom: "remote" });
    expect(made).toEqual({
      path: WT,
      branch: BRANCH,
      baseBranch: "main",
      baseSha: remote,
      created: true,
      dirty: false,
      setupCommand: null,
      copied: [".env.local"],
      startedFrom: "remote",
    });
    expect(run(wt, "rev-parse", "HEAD")).toBe(remote);
    expect(existsSync(path.join(wt, "remote.txt"))).toBe(true);
    expect(existsSync(path.join(wt, "b.txt"))).toBe(false);
    // The person's checkout stays where it was.
    expect(run(repo, "rev-parse", "HEAD")).toBe(local);
    expect(run(repo, "symbolic-ref", "--short", "HEAD")).toBe("feature");

    // Asked again with no base known yet (the answer to the first was lost): the remote's tip, not the checkout's line.
    expect(await ensure(folder, { startFrom: "remote" })).toMatchObject({
      created: false,
      baseBranch: "main",
      baseSha: remote,
      startedFrom: "remote",
    });
    // With the base the server keeps, that one, and nothing about where it started.
    const kept = await ensure(folder, { startFrom: "remote", baseSha: remote });
    expect(kept).toMatchObject({ created: false, baseSha: remote });
    expect(kept).not.toHaveProperty("startedFrom");
    // Without startFrom, as before: where it leaves the checkout's branch.
    const plain = await ensure(folder);
    expect(plain).toMatchObject({ created: false, baseBranch: "feature", baseSha: first });
    expect(plain).not.toHaveProperty("startedFrom");
  },
);

test.skipIf(!posix || !hasGit)(
  "without startFrom a new branch starts at the checkout; a branch made there is never read back as the remote's",
  async () => {
    const { folder, local } = await world();
    const made = await ensure(folder);
    expect(made).toMatchObject({ created: true, baseBranch: "feature", baseSha: local });
    expect(made).not.toHaveProperty("startedFrom");
    // The checkout's line is nearer than the remote's: the same base, nothing said about the remote.
    const again = await ensure(folder, { startFrom: "remote" });
    expect(again).toMatchObject({ created: false, baseBranch: "feature", baseSha: local });
    expect(again).not.toHaveProperty("startedFrom");
    // Anything but "remote" is refused.
    expect(await errorCode(() => ensure(folder, { startFrom: "local" }))).toBe("bad_request");
    expect(await errorCode(() => ensure(folder, { path: ".worktrees/c-other", branch: "x/y", startFrom: 1 }))).toBe(
      "bad_request",
    );
  },
);

test.skipIf(!posix || !hasGit)(
  "startFrom remote falls back to the checkout when the tip can't be read, or the worktree can't be added there",
  async () => {
    const { folder, repo, local, wt } = await world();
    run(repo, "symbolic-ref", "--delete", "refs/remotes/origin/HEAD");
    const noTip = await ensure(folder, { startFrom: "remote" });
    expect(noTip).toMatchObject({ created: true, baseBranch: "feature", baseSha: local, startedFrom: "checkout" });
    expect(run(wt, "rev-parse", "HEAD")).toBe(local);

    // A tip whose commit is here but whose files aren't (a partial clone that can't fetch them now).
    run(repo, "checkout", "-q", "-b", "doomed");
    writeFileSync(path.join(repo, "lost.txt"), `lost ${crypto.randomUUID()}\n`);
    run(repo, "add", "lost.txt");
    run(repo, "commit", "-qm", "lost");
    const tip = run(repo, "rev-parse", "HEAD");
    const blob = run(repo, "rev-parse", "HEAD:lost.txt");
    run(repo, "checkout", "-q", "feature");
    run(repo, "branch", "-D", "doomed");
    rmSync(path.join(repo, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
    run(repo, "update-ref", "refs/remotes/origin/main", tip);
    run(repo, "remote", "set-head", "origin", "main");
    expect(await remoteDefaultTip(repo)).toEqual({ branch: "main", sha: tip });
    const other = { path: ".worktrees/c-5e6f7a8b", branch: "agentes/dev/other-5e6f" };
    const fallback = await ensure(folder, { ...other, startFrom: "remote" });
    expect(fallback).toMatchObject({ created: true, baseBranch: "feature", baseSha: local, startedFrom: "checkout" });
    expect(run(path.join(folder, other.path), "rev-parse", "HEAD")).toBe(local);
    expect(run(repo, "rev-parse", other.branch)).toBe(local);
    expect(existsSync(path.join(folder, other.path, "b.txt"))).toBe(true);
  },
);

test.skipIf(!posix || !hasGit)("closing a clean worktree keeps nothing: saved is null and no ref is made", async () => {
  const { folder, repo, wt } = await world();
  await ensure(folder, { startFrom: "remote" });
  // Ignored files, the copied ones and `.agentes/` aren't work to keep.
  mkdirSync(path.join(wt, "node_modules"));
  writeFileSync(path.join(wt, "node_modules", "x.js"), "x\n");
  mkdirSync(path.join(wt, ".agentes"));
  writeFileSync(path.join(wt, ".agentes", "mission.md"), "# Mission\n");
  const answer = await remove(folder, SAVE);
  expect(answer).toEqual({ removed: true, saved: null });
  expect(parseWorktreeSaved(answer)).toBeNull();
  expect(existsSync(wt)).toBe(false);
  expect(tryOut(repo, "rev-parse", "--verify", "-q", REF)).toBe("");
  // The branch stays.
  expect(run(repo, "branch", "--list", BRANCH)).toContain(BRANCH);
});

test.skipIf(!posix || !hasGit)(
  "closing keeps what wasn't committed as one commit on the ref, on top of the worktree's HEAD; nothing else moves",
  async () => {
    const { folder, repo, remote, wt } = await world();
    await ensure(folder, { startFrom: "remote" });
    writeFileSync(path.join(wt, "step.txt"), "done\n");
    run(wt, "add", "step.txt");
    run(wt, "commit", "-qm", "a step");
    const head = run(wt, "rev-parse", "HEAD");
    // Unstaged, staged, untracked in a new folder, binary, and a tracked file deleted.
    writeFileSync(path.join(wt, "README.md"), "hi again\n");
    writeFileSync(path.join(wt, "staged.txt"), "staged\n");
    run(wt, "add", "staged.txt");
    mkdirSync(path.join(wt, "notes", "deep"), { recursive: true });
    writeFileSync(path.join(wt, "notes", "deep", "todo.md"), "- ship\n");
    const binary = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 0, 255]);
    writeFileSync(path.join(wt, "image.bin"), binary);
    rmSync(path.join(wt, ".env.example"));
    mkdirSync(path.join(wt, ".agentes"));
    writeFileSync(path.join(wt, ".agentes", "mission.md"), "# Mission\n");
    const gitDir = run(wt, "rev-parse", "--absolute-git-dir");
    const statusBefore = run(wt, "status", "--porcelain=v1", "--untracked-files=all");
    const stagedBefore = run(wt, "diff", "--cached", "--name-only");

    // A locked worktree isn't removed: what was kept stays on the ref, and the worktree as it was.
    run(repo, "worktree", "lock", wt);
    expect(await errorCode(() => remove(folder, SAVE))).toBe("bad_request");
    const sha = run(repo, "rev-parse", REF);
    expect(existsSync(wt)).toBe(true);
    expect(run(wt, "rev-parse", "HEAD")).toBe(head);
    expect(run(repo, "rev-parse", BRANCH)).toBe(head);
    expect(run(wt, "status", "--porcelain=v1", "--untracked-files=all")).toBe(statusBefore);
    expect(run(wt, "diff", "--cached", "--name-only")).toBe(stagedBefore);
    expect(stagedBefore).toBe("staged.txt");
    // The commit was built in an index of its own, gone with it.
    expect(existsSync(path.join(gitDir, "agentes-save-index"))).toBe(false);
    expect(existsSync(path.join(gitDir, "index"))).toBe(true);

    // The commit: on top of HEAD, with the message, by whoever the repository names, never on the branch.
    expect(run(repo, "rev-parse", `${REF}^`)).toBe(head);
    expect(run(repo, "log", "-1", "--format=%s%n%an <%ae>", REF)).toBe(
      `${SAVE.message}\nDev (agentes) <dev@agents.agentes.chat>`,
    );
    expect(run(repo, "show", "--name-status", "--format=", REF).split("\n").sort()).toEqual([
      "A\timage.bin",
      "A\tnotes/deep/todo.md",
      "A\tstaged.txt",
      "D\t.env.example",
      "M\tREADME.md",
    ]);
    const tree = run(repo, "ls-tree", "-r", "--name-only", REF).split("\n");
    for (const kept of ["README.md", "step.txt", "remote.txt", "staged.txt", "notes/deep/todo.md", "image.bin"]) {
      expect(tree).toContain(kept);
    }
    for (const left of [".env.local", ".agentes/mission.md", ".env.example"]) expect(tree).not.toContain(left);
    const bytes = spawnSync("git", ["show", `${REF}:image.bin`], { cwd: repo }).stdout;
    expect(new Uint8Array(bytes)).toEqual(binary);
    expect(run(repo, "show", `${REF}:README.md`)).toBe("hi again");
    expect(run(repo, "rev-parse", BRANCH)).toBe(head);
    expect(run(repo, "rev-parse", "refs/remotes/origin/main")).toBe(remote);

    // Asked again once it can go: the kept commit is answered, never kept again over what the stop left behind.
    writeFileSync(path.join(wt, "after.txt"), "later\n");
    run(repo, "worktree", "unlock", wt);
    const answer = await remove(folder, SAVE);
    expect(answer).toEqual({ removed: true, saved: { sha, files: 5 } });
    expect(parseWorktreeSaved(answer)).toEqual({ sha, files: 5 });
    expect(run(repo, "rev-parse", REF)).toBe(sha);
    expect(existsSync(wt)).toBe(false);
    // Gone already: the same commit again, and a ref nothing was kept on is null.
    expect(await remove(folder, SAVE)).toEqual({ removed: false, saved: { sha, files: 5 } });
    expect(await remove(folder, { ...SAVE, ref: `${REF}-other` })).toEqual({ removed: false, saved: null });
    // Without save, as before.
    expect(await remove(folder)).toEqual({ removed: false });
  },
);

test.skipIf(!posix || !hasGit)(
  "a file ensure copied that git doesn't ignore is never kept; only it changed is nothing to keep",
  async () => {
    const { folder, repo, wt } = await world();
    writeFileSync(path.join(repo, ".env"), "KEY=1\n");
    writeFileSync(path.join(repo, "agentes.json"), JSON.stringify({ copy: [".env"] }));
    expect((await ensure(folder)).copied).toEqual([".env"]);
    writeFileSync(path.join(wt, ".env"), "KEY=2\n");
    expect(await remove(folder, SAVE)).toEqual({ removed: true, saved: null });

    await ensure(folder);
    writeFileSync(path.join(wt, "x.txt"), "x\n");
    const answer = await remove(folder, SAVE);
    expect(answer).toMatchObject({ removed: true, saved: { files: 1 } });
    expect(run(repo, "ls-tree", "-r", "--name-only", REF).split("\n")).not.toContain(".env");
    expect(run(repo, "show", "--name-only", "--format=", REF)).toBe("x.txt");
  },
);

test.skipIf(!posix || !hasGit)(
  "a repository that names no author: the commit is the agent's by its handle; through the handler, on a paused computer",
  async () => {
    const { ws, folder, repo, wt } = await world();
    run(repo, "config", "--unset", "user.email");
    run(repo, "config", "--unset", "user.name");
    const saved = { global: process.env.GIT_CONFIG_GLOBAL, nosystem: process.env.GIT_CONFIG_NOSYSTEM };
    process.env.GIT_CONFIG_GLOBAL = "/dev/null";
    process.env.GIT_CONFIG_NOSYSTEM = "1";
    try {
      await ensure(folder);
      writeFileSync(path.join(wt, "wip.txt"), "wip\n");
      const scope = { signal: new AbortController().signal, output: () => {} };
      const ctx = { workspaceReal: ws, exec: true, token: "agm_x", paused: () => true };
      const req = {
        op: "mission.worktree" as const,
        action: "remove" as const,
        repo: "repos/app",
        path: WT,
        branch: BRANCH,
        save: SAVE,
        agent: AGENT,
      };
      const answer = (await handleRequest(ctx, req, scope)) as Removed;
      expect(answer).toMatchObject({ removed: true, saved: { files: 1 } });
      expect(run(repo, "log", "-1", "--format=%an <%ae>|%cn <%ce>", REF)).toBe(
        "dev <dev@agents.local>|dev <dev@agents.local>",
      );
      // The repository's own config is left as it was.
      expect(tryOut(repo, "config", "user.email")).toBe("");

      // Only the characters a handle keeps; with no agent at all, "agent".
      const keptBy = async (n: number, agent: AgentScope | null) => {
        const ref = REF.replace("/saved", `/kept-${n}`);
        await ensure(folder);
        writeFileSync(path.join(wt, "wip.txt"), `again ${n}\n`);
        await remove(folder, { ref, message: "Kept" }, agent);
        return run(repo, "log", "-1", "--format=%an <%ae>", ref);
      };
      expect(await keptBy(1, { ...AGENT, handle: "dev.ops" })).toBe("devops <devops@agents.local>");
      expect(await keptBy(2, null)).toBe("agent <agent@agents.local>");
    } finally {
      for (const [key, value] of [
        ["GIT_CONFIG_GLOBAL", saved.global],
        ["GIT_CONFIG_NOSYSTEM", saved.nosystem],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  },
);

test.skipIf(!posix || !hasGit)(
  "config that can run a program, in the repository or the worktree, is save_failed and nothing is removed",
  async () => {
    const { folder, repo, wt } = await world();
    await ensure(folder);
    writeFileSync(path.join(wt, "wip.txt"), "wip\n");
    run(repo, "config", "filter.evil.clean", "touch /tmp/never");
    await expect(remove(folder, SAVE)).rejects.toMatchObject({ code: "save_failed" });
    expect(existsSync(wt)).toBe(true);
    // Without save, the same refusal as any of the runner's git.
    expect(await errorCode(() => remove(folder))).toBe("bad_request");
    run(repo, "config", "--unset", "filter.evil.clean");

    // The worktree's own config (`extensions.worktreeConfig`).
    run(repo, "config", "extensions.worktreeConfig", "true");
    run(wt, "config", "--worktree", "core.pager", "less; touch /tmp/never");
    await expect(remove(folder, SAVE)).rejects.toMatchObject({
      code: "save_failed",
      message: expect.stringContaining("core.pager"),
    });
    expect(existsSync(wt)).toBe(true);
    expect(tryOut(repo, "rev-parse", "--verify", "-q", REF)).toBe("");
    expect(readFileSync(path.join(wt, "wip.txt"), "utf8")).toBe("wip\n");
  },
);

test.skipIf(!posix || !hasGit)(
  "a ref outside refs/agentes/ or one git refuses, and a message that isn't one, are bad_request before anything",
  async () => {
    const { folder, repo, wt } = await world();
    await ensure(folder);
    writeFileSync(path.join(wt, "wip.txt"), "wip\n");
    const refs = [
      "refs/heads/main",
      "refs/agentes",
      "refs/agentes/",
      "refs/agentes/../heads/main",
      "refs/agentes/has space",
      "refs/agentes/x.lock",
      "refs/agentes/a//b",
      `refs/agentes/${"a".repeat(201)}`,
      "",
    ];
    for (const ref of refs) expect(await errorCode(() => remove(folder, { ...SAVE, ref }))).toBe("bad_request");
    expect(await errorCode(() => remove(folder, { message: "x" }))).toBe("bad_request");
    expect(await errorCode(() => remove(folder, "save"))).toBe("bad_request");
    for (const message of ["", "   ", "a".repeat(2001), "with\0nul", 3]) {
      expect(await errorCode(() => remove(folder, { ...SAVE, message }))).toBe("bad_request");
    }
    expect(existsSync(wt)).toBe(true);
    expect(run(repo, "for-each-ref", "refs/agentes/")).toBe("");
    // The longest ref it takes, and a long message.
    const longest = `refs/agentes/${"a".repeat(200)}`;
    expect(await remove(folder, { ref: longest, message: "m".repeat(2000) })).toMatchObject({
      removed: true,
      saved: { files: 1 },
    });
  },
);

test.skipIf(!posix || !hasGit)(
  "two removes of one worktree at once run one after the other: one removes, both answer the same commit",
  async () => {
    const { folder, repo, wt } = await world();
    await ensure(folder);
    writeFileSync(path.join(wt, "wip.txt"), "wip\n");
    const answers = await Promise.all([remove(folder, SAVE), remove(folder, SAVE), remove(folder, SAVE)]);
    const sha = run(repo, "rev-parse", REF);
    expect(answers.filter((a) => a.removed)).toHaveLength(1);
    expect(answers.map((a) => a.saved as WorktreeSaved)).toEqual([
      { sha, files: 1 },
      { sha, files: 1 },
      { sha, files: 1 },
    ]);
    expect(existsSync(wt)).toBe(false);
    // An ensure asked meanwhile waits too: it adds the worktree again from its branch.
    const [again, removed] = await Promise.all([ensure(folder), remove(folder, SAVE)]);
    expect(again.created).toBe(true);
    expect(removed).toEqual({ removed: true, saved: { sha, files: 1 } });
  },
);

test("the log line says where a branch starts and that work is kept, never the message it is kept with", () => {
  const base = { op: "mission.worktree" as const, repo: "repos/app", path: WT, branch: BRANCH, agent: AGENT };
  expect(describeRequest({ ...base, action: "ensure", startFrom: "remote" })).toBe(
    `[dev] mission.worktree ensure ${WT} (starting from the remote)`,
  );
  expect(describeRequest({ ...base, action: "ensure" })).toBe(`[dev] mission.worktree ensure ${WT}`);
  const keeps = describeRequest({ ...base, action: "remove", save: { ref: REF, message: "secret plan" } });
  expect(keeps).toBe(`[dev] mission.worktree remove ${WT} (keeping what isn't committed)`);
  expect(keeps).not.toContain("secret");
  expect(describeRequest({ ...base, action: "remove" })).toBe(`[dev] mission.worktree remove ${WT}`);
});
