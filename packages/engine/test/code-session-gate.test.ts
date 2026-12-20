import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { MachineRequest } from "@agenteschat/adapters";
import { and, eq, schema } from "@agenteschat/db";
import {
  BROWSER_SCOPE,
  type CodeSessionRow,
  codeSessionContext,
  createBrowserToolSource,
  createDesktopToolSource,
  DESKTOP_SCOPE,
  grantScopes,
  importSkillZip,
  type MachineCaller,
  type MachineStatus,
  onlyReads,
  READ_ONLY,
  SANDBOX_SCOPE,
  setAgentSkills,
  type ToolContext,
} from "../src";
import { agentOn, codeSession, conversationRoot, pairedComputer, sessionRun, WORKTREE } from "./code-session-helpers";
import { fakeHub as desktopHub } from "./desktop-fixtures";
import { type Fixture, setup } from "./fixtures";
import { connectedComputer, type FakeRunnerOptions } from "./machine-fixtures";

/**
 * A code session's worktree changes one turn at a time (ADR 0215 §15): a turn that doesn't hold it only reads there,
 * through the engine's own tools too, and Claude Code or Codex tasks wait for it in the computer's line. What the
 * session's tools save goes in its folder, under its `.agentes/` unless a path is given (ADR 0215 §3), and a secret's
 * file goes there only where git ignores it.
 */

setDefaultTimeout(30_000);

let f: Fixture;
afterEach(async () => {
  await f?.machineHub?.stop();
  const current = f;
  f = undefined as unknown as Fixture;
  await current?.close();
});

type Exec = Parameters<NonNullable<FakeRunnerOptions["exec"]>>[0];
type RunRow = typeof schema.agentRuns.$inferSelect;

const READ_ONLY_CODE = { code: "code_session.read_only" };
/** Who has the worktree, as a turn in the main conversation reads it while conversation 2's turn writes. */
const SECOND = "your turn in this session's conversation 2";

/** A run's tool context in the session, as its executor builds it: `claimFor` takes the write when it is free. */
async function ctxOf(row: CodeSessionRow, run: RunRow, as: "claimFor" | "runId" = "claimFor"): Promise<ToolContext> {
  const codeSession = await codeSessionContext(f.db, f.org.id, row.channelId, f.agent.id, { [as]: run.id });
  return {
    db: f.db,
    orgId: f.org.id,
    agentId: f.agent.id,
    runId: run.id,
    channelId: row.channelId,
    threadRootId: run.threadRootId,
    triggerMessageId: run.triggerMessageId,
    ...(codeSession ? { codeSession } : {}),
  };
}

const call = async (ctx: ToolContext, name: string, input: Record<string, unknown>) => {
  const outcome = await f.tools?.invoke(ctx, { toolUseId: crypto.randomUUID(), name, input });
  if (outcome?.type !== "result") throw new Error(`expected a result, got ${outcome?.type}`);
  return outcome.output;
};

/**
 * Dev's session on a connected computer with two conversations: the turn in conversation 2 started first and holds the
 * worktree (`writes`), the one in the main conversation started after it and only reads (`reads`).
 */
async function twoTurns(options: { exec?: (req: Exec) => ReturnType<NonNullable<FakeRunnerOptions["exec"]>> } = {}) {
  f = await setup({ machines: true, skillTools: true, reply: () => ({ chunks: ["ok"] }) });
  const execs: Exec[] = [];
  const { paired, runner } = await connectedComputer(f, {
    exec: (req) => {
      execs.push(req);
      return options.exec?.(req) ?? { exitCode: 0, stdout: "ok", stderr: "" };
    },
  });
  const row = await codeSession(f, { machineId: paired.machineId });
  const second = await conversationRoot(f, row, 2);
  const writer = await sessionRun(f, row, second);
  const writes = await ctxOf(row, writer);
  const reader = await sessionRun(f, row, row.rootMessageId);
  const reads = await ctxOf(row, reader);
  return { mac: paired.machineId, runner, execs, row, writer, writes, reader, reads };
}

const fileText = (bytes: Uint8Array | undefined) => (bytes ? new TextDecoder().decode(bytes) : undefined);

describe("a turn that doesn't hold the worktree only reads there", () => {
  test("its run's context says so; files and a skill's script are refused with who has it and a code", async () => {
    const t = await twoTurns();
    expect(t.writes.codeSession).toEqual({ id: t.row.id, place: { machineId: t.mac, cwd: WORKTREE }, writes: true });
    expect(t.reads.codeSession).toEqual({ id: t.row.id, place: { machineId: t.mac, cwd: WORKTREE }, writes: false });
    // A call during a run reads who has it, the same answer.
    expect((await ctxOf(t.row, t.reader, "runId")).codeSession?.writes).toBe(false);

    const refusedFile = { content: READ_ONLY.file(SECOND), isError: true, data: READ_ONLY_CODE };
    expect(await call(t.reads, "write_file", { path: "src/login.ts", content: "x" })).toMatchObject(refusedFile);
    expect(
      await call(t.reads, "import_file", { artifact_id: crypto.randomUUID(), path: "docs/spec.md" }),
    ).toMatchObject(refusedFile);
    expect(await call(t.reads, "run_skill_script", { skill: "charts", path: "scripts/plot.py" })).toMatchObject(
      refusedFile,
    );
    expect(t.runner.files.has(`${WORKTREE}/src/login.ts`)).toBe(false);
    expect(t.execs).toEqual([]);

    // The turn that holds it changes files; the reading one reads them.
    expect((await call(t.writes, "write_file", { path: "src/login.ts", content: "x" })).content).toBe(
      "Wrote src/login.ts (1 bytes).",
    );
    expect(fileText(t.runner.files.get(`${WORKTREE}/src/login.ts`))).toBe("x");
    const read = await call(t.reads, "read_file", { path: "src/login.ts" });
    expect(read.isError).toBeUndefined();
    expect(read.content).toStartWith("src/login.ts (1 bytes;");

    // Who has it, in its state: a writer waiting on an approval still holds it.
    await f.db.update(schema.agentRuns).set({ status: "waiting_approval" }).where(eq(schema.agentRuns.id, t.writer.id));
    expect((await call(t.reads, "write_file", { path: "a.ts", content: "x" })).content).toBe(
      READ_ONLY.file(`${SECOND}, which waits for a person's approval,`),
    );
    // A turn's reading is decided as it starts: once the writer ended it still only reads, told it's another turn's.
    await f.db.update(schema.agentRuns).set({ status: "done" }).where(eq(schema.agentRuns.id, t.writer.id));
    expect((await call(t.reads, "write_file", { path: "a.ts", content: "x" })).content).toBe(
      READ_ONLY.file("another turn in this session"),
    );
    // The next turn takes it.
    const next = await ctxOf(t.row, await sessionRun(f, t.row, t.row.rootMessageId));
    expect(next.codeSession?.writes).toBe(true);
    expect((await call(next, "write_file", { path: "a.ts", content: "x" })).isError).toBeUndefined();
  });

  test("run_code runs only bash that only reads, in the worktree; the holder runs anything", async () => {
    const t = await twoTurns();
    const ran = await call(t.reads, "run_code", { language: "bash", code: "git status && git diff --stat" });
    expect(ran.isError).toBe(false);
    expect(t.execs.at(-1)?.cwd).toBe(WORKTREE);
    const before = t.execs.length;
    for (const input of [
      { language: "bash", code: "rm -rf dist" },
      { language: "bash", code: "cat a.ts > b.ts" },
      { language: "bash", code: "git commit -am wip" },
      { language: "python", code: "print(1)" },
    ]) {
      expect(await call(t.reads, "run_code", input)).toMatchObject({
        content: READ_ONLY.command(SECOND),
        isError: true,
        data: READ_ONLY_CODE,
      });
    }
    expect(t.execs).toHaveLength(before);
    expect((await call(t.writes, "run_code", { language: "bash", code: "rm -rf dist" })).isError).toBe(false);
    expect(t.execs).toHaveLength(before + 1);
    expect(t.execs.at(-1)?.cwd).toBe(WORKTREE);
  });

  test("onlyReads: bash run_code and shell start_task commands that only read", () => {
    expect(onlyReads("run_code", { language: "bash", code: "git log --oneline | head -5" })).toBe(true);
    expect(onlyReads("run_code", { language: "bash", code: "ls src; grep -rn login src" })).toBe(true);
    expect(onlyReads("run_code", { language: "bash", code: "git branch -D old" })).toBe(false);
    expect(onlyReads("run_code", { language: "bash", code: "echo $(rm -rf x)" })).toBe(false);
    expect(onlyReads("run_code", { language: "python", code: "ls" })).toBe(false);
    expect(onlyReads("start_task", { executor: "shell", command: "git diff" })).toBe(true);
    expect(onlyReads("start_task", { command: "ls" })).toBe(true);
    expect(onlyReads("start_task", { executor: "shell", command: "make fix" })).toBe(false);
    expect(onlyReads("start_task", { prompt: "Look at the code", command: "ls" })).toBe(false);
    expect(onlyReads("write_file", { path: "a", content: "b" })).toBe(false);
    expect(onlyReads("run_code", null)).toBe(false);
  });
});

describe("tasks in a session", () => {
  test("a shell task that changes things is refused; Claude Code is queued for the worktree, or refused elsewhere", async () => {
    const t = await twoTurns();
    // `computer` is offered with another device in the workspace.
    await pairedComputer(f, "Box");
    expect(
      await call(t.reads, "start_task", { title: "Fix it", executor: "shell", command: "make fix" }),
    ).toMatchObject({ content: READ_ONLY.shell(SECOND), isError: true, data: READ_ONLY_CODE });
    expect(
      await call(t.reads, "start_task", { title: "Fix it", prompt: "Fix the login", computer: "Box" }),
    ).toMatchObject({ content: READ_ONLY.elsewhere(SECOND), isError: true, data: READ_ONLY_CODE });
    expect(await f.db.select().from(schema.machineTasks)).toEqual([]);

    // Without `computer`: in the session computer's line, for the worktree, and a walk of the line queued at once.
    const queued = await call(t.reads, "start_task", { title: "Fix the login", prompt: "Fix the login" });
    expect(queued.isError).toBeUndefined();
    expect(queued.content).toBe(READ_ONLY.queuedPlanner(SECOND));
    const [task] = await f.db.select().from(schema.machineTasks);
    expect(task).toMatchObject({
      machineId: t.mac,
      channelId: t.row.channelId,
      executor: "claude",
      status: "queued",
      mode: "write",
      cwd: WORKTREE,
      missionId: null,
    });
    expect((queued.data as { task?: { id: string } } | undefined)?.task?.id).toBe(task?.id);
    const jobs = await f.db
      .select()
      .from(schema.outbox)
      .where(and(eq(schema.outbox.orgId, f.org.id), eq(schema.outbox.kind, "machine.queue_retry")));
    expect(jobs.map((j) => [j.dedupeKey, j.payload])).toEqual([
      [`machine.queue_retry:${t.mac}:task:${task?.id}`, { machineId: t.mac }],
    ]);
    // Nothing started on the computer.
    expect(t.runner.sent.filter((s) => s.type === "request" && s.op === "task.start")).toEqual([]);

    // The holder's own task waits behind its turn.
    expect((await call(t.writes, "start_task", { title: "Run the tests", prompt: "Run the tests" })).content).toBe(
      READ_ONLY.queuedHolder(),
    );
    expect((await f.db.select().from(schema.machineTasks)).map((x) => x.mode)).toEqual(["write", "write"]);
    // A session's task works on the session's branch.
    const branched = await call(t.writes, "start_task", { title: "Fix", prompt: "Fix", branch: "other" });
    expect(branched).toMatchObject({ isError: true });
    expect(branched.content).toContain("leave `branch` out");
  });
});

describe("a secret's file in the session's worktree", () => {
  const ASK = { name: "API_KEY", purpose: "run the tests", target: "file", path: ".env.local" };

  async function asking(exit: number | "fails") {
    const t = await twoTurns({
      exec: (req) =>
        !req.command.startsWith("git check-ignore")
          ? { exitCode: 0, stdout: "", stderr: "" }
          : exit === "fails"
            ? { fail: { code: "offline", message: "The computer is offline" } }
            : { exitCode: exit, stdout: "", stderr: "" },
    });
    const outcome = await f.tools?.invoke(t.writes, {
      toolUseId: crypto.randomUUID(),
      name: "request_secret",
      input: ASK,
    });
    const out = outcome?.type === "result" ? outcome.output : null;
    return { ...t, outcome, out, requests: await f.db.select().from(schema.secretRequests) };
  }

  test("git ignores it: asked of git in the worktree, then the person is asked", async () => {
    const t = await asking(0);
    expect(t.execs).toMatchObject([{ command: "git check-ignore -q -- '.env.local'", cwd: WORKTREE }]);
    expect(t.outcome).toEqual({ type: "secret", requestId: t.requests[0]?.id ?? "" });
    expect(t.requests).toMatchObject([{ name: "API_KEY", status: "pending", targetPath: `${WORKTREE}/.env.local` }]);
  });

  test("git doesn't ignore it: refused, it would be committed", async () => {
    const t = await asking(1);
    expect(t.out).toMatchObject({
      isError: true,
      content:
        "In this session .env.local would be committed: git doesn't ignore it. Ask for a file the repository ignores (often .env.local), or use target env.",
    });
    expect(t.requests).toEqual([]);
  });

  test("git couldn't be asked: refused too", async () => {
    const t = await asking("fails");
    expect(t.out).toMatchObject({
      isError: true,
      content: "Couldn't check whether git ignores .env.local in this session: try again, or use target env.",
    });
    expect(t.requests).toEqual([]);
  });

  test("never in the session's own .agentes folder", async () => {
    const t = await asking(1);
    const before = t.execs.length;
    const out = await call(t.writes, "request_secret", { ...ASK, name: "OTHER_KEY", path: ".agentes/key" });
    expect(out).toMatchObject({
      isError: true,
      content: "With target file, give a path inside your workspace (e.g. .npmrc).",
    });
    expect(t.execs).toHaveLength(before);
  });
});

/** A stored zip of `files`, as a skill is imported. */
function zipOf(files: Record<string, string>) {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [path, text] of Object.entries(files)) {
    const name = enc.encode(path);
    const data = enc.encode(text);
    const local = new Uint8Array(30 + name.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(data, 30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const size = centrals.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const part of [...locals, ...centrals, eocd]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

describe("where the session's tools save", () => {
  test("read_skill_file saves a skill's file under the session's .agentes/skills", async () => {
    const t = await twoTurns();
    const md = "---\nname: charts\ndescription: Draws charts.\n---\nSee references/manual.pdf.";
    const zip = zipOf({ "SKILL.md": md, "references/manual.pdf": "%PDF" });
    const skill = await importSkillZip({ db: f.db, blobs: f.artifactDeps.blobs }, f.owner.id, f.org.id, zip);
    await setAgentSkills(f.db, f.owner.id, f.org.id, f.agent.id, [{ skillId: skill.id, enabled: true }]);
    const out = await call(t.writes, "read_skill_file", { name: "charts", path: "references/manual.pdf" });
    const saved = `${WORKTREE}/.agentes/skills/charts/references/manual.pdf`;
    expect(out.data).toEqual({ path: saved });
    expect(out.content).toContain(
      "saved to .agentes/skills/charts/references/manual.pdf in this session's folder: open it there with your own tools",
    );
    expect(fileText(t.runner.files.get(saved))).toBe("%PDF");
  });

  /** The agent's browser on its computer, at protocol 12 (one command at a time), every command answered. */
  async function browserInSession() {
    const calls: MachineRequest[] = [];
    const holder: { machineId?: string } = {};
    const hub: MachineCaller = {
      async status(id) {
        if (id !== holder.machineId) return null;
        return {
          id,
          orgId: f.org.id,
          name: "Mac",
          online: true,
          execAllowed: true,
          os: "darwin",
          protocol: 12,
          executors: { browser: { available: true, version: "0.39.1" } },
          paused: null,
          access: { folders: [], tools: { claude: true, codex: true, commands: true, browser: true } },
        } as MachineStatus;
      },
      async call(_id, request) {
        calls.push(request as MachineRequest);
        return { success: true, data: { url: "https://shop.example/" } } as never;
      },
    };
    f = await setup({
      toolSources: [createBrowserToolSource({ machines: { hub }, publicUrl: "http://localhost:3000" })],
    });
    const mac = await pairedComputer(f, "Mac");
    holder.machineId = mac;
    await agentOn(f, mac);
    await grantScopes(f.db, f.org.id, f.agent.id, [{ connectionId: null, scope: BROWSER_SCOPE }]);
    const row = await codeSession(f, { machineId: mac });
    const ctx = await ctxOf(row, await sessionRun(f, row, row.rootMessageId));
    const acts = () => calls.flatMap((c) => (c.op === "browser.act" ? [{ command: c.command, args: c.args }] : []));
    return { ctx, acts, row };
  }

  test("browser_screenshot and browser_upload: in the session's folder on its computer, else the agent's", async () => {
    const b = await browserInSession();
    expect(b.ctx.codeSession?.place?.cwd).toBe(WORKTREE);
    const shot = await call(b.ctx, "browser_screenshot", {});
    const path = (shot.data as { path: string }).path;
    expect(path).toMatch(new RegExp(`^${WORKTREE.replace(/\./g, "\\.")}/\\.agentes/screenshots/[^/]+\\.png$`));
    expect(shot.content).toStartWith(`Saved ${path.slice(WORKTREE.length + 1)} in this session's folder.`);
    expect(b.acts().at(-1)).toEqual({ command: "screenshot", args: [path] });

    const named = await call(b.ctx, "browser_screenshot", { path: "shots/cart.png" });
    expect((named.data as { path: string }).path).toBe(`${WORKTREE}/shots/cart.png`);
    expect(named.content).toStartWith("Saved shots/cart.png in this session's folder.");

    await call(b.ctx, "browser_upload", { target: "e4", path: "reports/q3.pdf" });
    expect(b.acts().at(-1)).toEqual({ command: "upload", args: ["@e4", `${WORKTREE}/reports/q3.pdf`] });
    expect((await call(b.ctx, "browser_upload", { target: "e4", path: "../q3.pdf" })).isError).toBe(true);

    // A session whose worktree is on another computer than the browser's: the agent's own folder.
    const elsewhere = {
      ...b.ctx,
      codeSession: { id: b.row.id, place: { machineId: crypto.randomUUID(), cwd: WORKTREE } },
    };
    const own = await call(elsewhere, "browser_screenshot", {});
    expect((own.data as { path: string }).path).toMatch(/^screenshots\/[^/]+\.png$/);
    expect(own.content).toContain(" in your folder.");
  });

  test("desktop_screenshot and a file a plan opens: in the session's folder on its computer", async () => {
    const holder: { hub?: MachineCaller } = {};
    f = await setup({
      toolSources: [
        createDesktopToolSource({
          machines: {
            hub: {
              status: (id) => (holder.hub as MachineCaller).status(id),
              call: (id, request, o) => (holder.hub as MachineCaller).call(id, request, o),
            },
          },
          publicUrl: "http://localhost:3000",
        }),
      ],
    });
    const box = await pairedComputer(f, "Box");
    await agentOn(f, box);
    const fake = desktopHub({ machineId: box, orgId: f.org.id });
    holder.hub = fake.hub;
    await grantScopes(f.db, f.org.id, f.agent.id, [
      { connectionId: null, scope: DESKTOP_SCOPE },
      { connectionId: null, scope: SANDBOX_SCOPE },
    ]);
    const row = await codeSession(f, { machineId: box });
    const ctx = await ctxOf(row, await sessionRun(f, row, row.rootMessageId));

    const shot = await call(ctx, "desktop_screenshot", {});
    const path = (shot.data as { path: string }).path;
    expect(path).toMatch(new RegExp(`^${WORKTREE.replace(/\./g, "\\.")}/\\.agentes/screenshots/[^/]+\\.jpg$`));
    expect(shot.content).toStartWith(`Saved ${path.slice(WORKTREE.length + 1)} in this session's folder:`);
    expect(fake.calls.at(-1)).toMatchObject({ op: "write", path });

    const named = await call(ctx, "desktop_screenshot", { path: "shots/a.png" });
    expect((named.data as { path: string }).path).toBe(`${WORKTREE}/shots/a.jpg`);

    const opened = await call(ctx, "desktop_do", { steps: [{ do: "open", path: "reports/q3.ods" }] });
    expect(opened.isError).toBeUndefined();
    expect(fake.calls.flatMap((c) => (c.op === "desktop.act" ? [c.action] : []))).toEqual([
      { kind: "open_file", path: `${WORKTREE}/reports/q3.ods` },
    ]);
  });
});
