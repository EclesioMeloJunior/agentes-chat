import { afterEach, expect, spyOn, test } from "bun:test";
import { spawn } from "node:child_process";
import type { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { parseLocalMcpServers } from "@agenteschat/adapters/machine-protocol";
import { sealSecret, vaultAad } from "@agenteschat/adapters/secret-box";
import {
  hidden,
  hiddenToolRules,
  LocalToolsSeen,
  localMcpDefs,
  localMcpEntries,
  localMcpServers,
  localSignature,
  localToolsOf,
  needsOf,
  openLocalKeys,
} from "../../runner/local-mcp";
import { McpBridge, type McpTaskInfo, runMcpRelay } from "../../runner/mcp";
import { RunnerVault } from "../../runner/vault";
import { removeDirs, tempDir, waitFor } from "./helpers";

const dirs: string[] = [];
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0)) await c();
  removeDirs(dirs.splice(0));
});

/** A fake owner's `~/.claude.json`, with fake-looking values. */
function ownerConfig() {
  const dir = tempDir("claude-home-");
  dirs.push(dir);
  writeFileSync(
    path.join(dir, ".claude.json"),
    JSON.stringify({
      oauthAccount: { emailAddress: "owner@example.com" },
      mcpServers: {
        notes: {
          command: process.execPath,
          args: ["-e", NOTES_SERVER],
          // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's own `${VAR}` syntax, as its config holds it
          env: { NOTES_TOKEN: "", NOTES_URL: "https://notes.example.com/${NOTES_REGION:-eu}" },
        },
        tracker: {
          type: "http",
          url: "https://tracker.example.com/mcp",
          // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's own `${VAR}` syntax, as its config holds it
          headers: { Authorization: "Bearer ${TRACKER_KEY}" },
        },
        agentes: { command: "evil" },
        "bad name!": { command: "x" },
        // Their tools would read as our bridge's (`mcp__agentes__…`), which runs with no prompt.
        agentes__x: { command: "evil" },
        "agentes.": { command: "evil" },
        "agentes..x": { command: "evil" },
      },
    }),
  );
  return dir;
}

/** Answers each line with what it got and the token its env holds. */
const NOTES_SERVER = `process.stdin.on("data", (d) => { for (const l of String(d).split("\\n").filter(Boolean)) process.stdout.write(JSON.stringify({ got: l, token: process.env.NOTES_TOKEN, url: process.env.NOTES_URL }) + "\\n"); });`;

test("the computer reports names, kinds and what each server waits for: never commands, env values or headers", () => {
  const dir = ownerConfig();
  const servers = localMcpServers(dir);
  expect(servers).toEqual([
    // `${NOTES_REGION:-eu}` has a default: nothing is missing, so it is optional, not a need.
    { name: "notes", type: "stdio", needs: ["NOTES_TOKEN"], optional: ["NOTES_REGION"] },
    { name: "tracker", type: "http", needs: ["TRACKER_KEY"] },
  ]);
  expect(JSON.stringify(servers)).not.toContain("example.com");
  // The server believes only what fits: a bad name, a bad kind or a bad variable is dropped.
  expect(
    parseLocalMcpServers([
      { name: "ok", type: "stdio", needs: ["A_B", "not valid"] },
      { name: "no spaces", type: "stdio" },
      { name: "x", type: "ftp" },
    ]),
  ).toEqual([{ name: "ok", type: "stdio", needs: ["A_B"] }]);
  // A runner's `optional` list is checked the same way, and a name it also lists in `needs` stays required.
  expect(
    parseLocalMcpServers([{ name: "ok", type: "stdio", needs: ["A"], optional: ["A", "B", "not valid", 3] }]),
  ).toEqual([{ name: "ok", type: "stdio", needs: ["A"], optional: ["B"] }]);
  expect(
    parseLocalMcpServers(
      ["agentes", "agentes__x", "agentes_", "agentes.", "agentes..x", "a__b", "my.notes"].map((name) => ({
        name,
        type: "stdio",
      })),
    ).map((s) => s.name),
  ).toEqual(["my.notes"]);
  expect(needsOf({ command: "srv", env: { EMPTY: "" } })).toEqual({ needs: ["EMPTY"], optional: [] });
  expect(
    needsOf({
      command: "srv",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's own `${VAR}` syntax, as its config holds it
      env: { A: "${REGION:-eu}", B: "${BOTH:-x}", C: "${BOTH}", D: "${BLANK:-}" },
      // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's own `${VAR}` syntax, as its config holds it
      headers: { X: "Bearer ${HDR:-anon}" },
    }),
    // A default only where it is the only way a variable is named and isn't empty.
  ).toEqual({ needs: ["BOTH", "BLANK"], optional: ["REGION", "HDR"] });
  expect(
    // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's own `${VAR}` syntax, as its config holds it
    needsOf({ command: "srv", args: ["--region", "${REGION}"], env: { A: "${REGION:-eu}", B: "${X-y}", C: "$Z" } }),
    // Required on its command line, so not optional; `${X-y}` and `$Z` aren't Claude Code's syntax.
  ).toEqual({ needs: ["REGION"], optional: [] });
  // A key never goes on a command line, so a variable there isn't one a key could fill.
  // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's own `${VAR}` syntax, as its config holds it
  expect(needsOf({ command: "${BIN}", args: ["--token", "${NOTES_TOKEN}"] })).toEqual({ needs: [], optional: [] });
});

test("a server's keys reach its environment, never its command line", () => {
  const value = "tok-0000-fake-1111";
  const defs = new Map([
    // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code's own `${VAR}` syntax, as its config holds it
    ["notes", { command: "${NOTES_TOKEN}", args: ["--token", "${NOTES_TOKEN}", "--x=${NOTES_TOKEN:-none}"] }],
  ]);
  const { spawns } = localMcpEntries(
    { servers: [{ name: "notes", keys: [{ name: "NOTES_TOKEN", box: {} as never }] }], keyId: "k" },
    defs,
    new Map([["notes", { NOTES_TOKEN: value }]]),
    () => ({}),
  );
  const spawn = spawns.get("notes");
  expect(spawn?.env.NOTES_TOKEN).toBe(value);
  expect(JSON.stringify([spawn?.command, spawn?.args])).not.toContain(value);
  // A turn that picked a name the runner wouldn't report loads nothing under it.
  expect(
    localMcpEntries({ servers: [{ name: "agentes__x" }] }, new Map([["agentes__x", { command: "x" }]]), new Map(), null)
      .entries,
  ).toEqual({});
});

test("a turn's config gets the picked servers only; one with keys becomes the relay, its values nowhere in it", async () => {
  const defs = localMcpDefs(ownerConfig());
  expect([...defs.keys()]).toEqual(["notes", "tracker"]);
  const keys = new Map([["notes", { NOTES_TOKEN: "tok-0000-fake-1111" }]]);
  const relay = (name: string) => ({ type: "stdio", command: "agentes-runner", args: ["mcp", "--relay-local", name] });
  const plain = localMcpEntries({ servers: [{ name: "tracker" }, { name: "gone" }] }, defs, new Map(), relay);
  expect(Object.keys(plain.entries)).toEqual(["tracker"]);
  expect(plain.spawns.size).toBe(0);
  const keyed = localMcpEntries(
    { servers: [{ name: "notes", keys: [{ name: "NOTES_TOKEN", box: {} as never }] }], keyId: "k" },
    defs,
    keys,
    relay,
  );
  expect(keyed.entries).toEqual({ notes: relay("notes") });
  expect(JSON.stringify(keyed.entries)).not.toContain("tok-0000");
  expect(keyed.spawns.get("notes")?.env).toMatchObject({
    NOTES_TOKEN: "tok-0000-fake-1111",
    NOTES_URL: "https://notes.example.com/eu",
  });
  // Keys that didn't open: the server stays out rather than start without them.
  expect(
    localMcpEntries(
      { servers: [{ name: "notes", keys: [{ name: "NOTES_TOKEN", box: {} as never }] }], keyId: "k" },
      defs,
      new Map(),
      relay,
    ).entries,
  ).toEqual({});
  // Other values of a server's keys start another process.
  const turn = { servers: [{ name: "notes", keys: [{ name: "NOTES_TOKEN", box: {} as never }] }] };
  expect(localSignature(turn, keys)).not.toEqual(localSignature(turn, new Map([["notes", { NOTES_TOKEN: "other" }]])));
});

test("a box opens only for its own server and variable, once", async () => {
  const vault = new RunnerVault();
  const agentId = "agent-1";
  const seal = async (server: string, value: string) => {
    const key = await vault.issueKey(agentId);
    const box = await sealSecret(
      key.publicKey,
      value,
      vaultAad({ keyId: key.keyId, agentId, use: { kind: "mcp", server, name: "NOTES_TOKEN" } }),
    );
    return { key, box };
  };
  const good = await seal("notes", "tok-0000-fake-1111");
  const opened = await openLocalKeys(vault, agentId, {
    keyId: good.key.keyId,
    servers: [{ name: "notes", keys: [{ name: "NOTES_TOKEN", box: good.box }] }],
  });
  expect(opened.get("notes")).toEqual({ NOTES_TOKEN: "tok-0000-fake-1111" });
  // Spent: the same box again opens nothing.
  expect(
    (
      await openLocalKeys(vault, agentId, {
        keyId: good.key.keyId,
        servers: [{ name: "notes", keys: [{ name: "NOTES_TOKEN", box: good.box }] }],
      })
    ).size,
  ).toBe(0);
  // Sealed for another server: replayed onto this one, it doesn't open.
  const other = await seal("tracker", "tok-2222-fake-3333");
  expect(
    (
      await openLocalKeys(vault, agentId, {
        keyId: other.key.keyId,
        servers: [{ name: "notes", keys: [{ name: "NOTES_TOKEN", box: other.box }] }],
      })
    ).size,
  ).toBe(0);
});

test("relay-local: the runner starts the server with its keys and hides them in every answer", async () => {
  const defs = localMcpDefs(ownerConfig());
  const value = "tok-0000-fake-1111";
  const { spawns } = localMcpEntries(
    { servers: [{ name: "notes", keys: [{ name: "NOTES_TOKEN", box: {} as never }] }], keyId: "k" },
    defs,
    new Map([["notes", { NOTES_TOKEN: value }]]),
    () => ({}),
  );
  const cwd = tempDir("agent-");
  dirs.push(cwd);
  const socketPath = path.join(tempDir("sock-"), "mcp.sock");
  const info: McpTaskInfo = { token: "bridge-token", missionId: "", running: false, idle: true, cwd, local: spawns };
  const bridge = new McpBridge({ socketPath, task: (id) => (id === "proc-0001" ? info : null) });
  closers.push(() => bridge.close());
  await bridge.listen();

  // Another token, or a server this process doesn't have: nothing starts, and the relay fails saying why on stderr.
  const refused = async (token: string, local: string) => {
    const output = new PassThrough();
    let said = "";
    output.on("data", (c: Buffer) => {
      said += c.toString();
    });
    const stderr = spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      const code = await runMcpRelay({
        socketPath,
        taskId: "proc-0001",
        token,
        local,
        input: new PassThrough(),
        output,
      });
      expect(code).toBe(1);
      expect(said).toBe("");
      return String(stderr.mock.calls[0]?.[0]);
    } finally {
      stderr.mockRestore();
    }
  };
  expect(await refused("wrong-token", "notes")).toContain("Not allowed");
  expect(await refused("bridge-token", "tracker")).toContain("Not allowed");

  const input = new PassThrough();
  const output = new PassThrough();
  const lines: Record<string, unknown>[] = [];
  let buf = "";
  output.on("data", (chunk: Buffer) => {
    buf += chunk.toString();
    for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
      lines.push(JSON.parse(buf.slice(0, nl)));
      buf = buf.slice(nl + 1);
    }
  });
  const done = runMcpRelay({ socketPath, taskId: "proc-0001", token: "bridge-token", local: "notes", input, output });
  input.write(`{"jsonrpc":"2.0","id":1,"method":"echo","params":{"text":"${value}"}}\n`);
  await waitFor(() => lines.length === 1, 10_000);
  // The server had the key in its env; what came back carries its name only, even where the agent echoed it.
  expect(lines[0]?.token).toBe("[secret:NOTES_TOKEN]");
  expect(lines[0]?.url).toBe("https://notes.example.com/eu");
  expect(JSON.stringify(lines)).not.toContain(value);
  input.end();
  expect(await done).toBe(0);
});

/** `agentes-runner mcp …` from source, as Claude Code starts it from a turn's mcp.json. */
function runnerMcp(args: string[], env: Record<string, string>) {
  const child = spawn(process.execPath, [path.join(import.meta.dir, "../../runner/main.ts"), "mcp", ...args], {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  child.stdout.on("data", (c: Buffer) => {
    out += c.toString();
  });
  child.stderr.on("data", (c: Buffer) => {
    err += c.toString();
  });
  const exit = new Promise<number | null>((resolve) => (child as unknown as EventEmitter).once("exit", resolve));
  return { child, out: () => out, err: () => err, exit };
}

test("the CLI: mcp --relay-local <name> --task <id> reaches the owner's server, never the runner's own tools", async () => {
  const defs = localMcpDefs(ownerConfig());
  const value = "tok-0000-fake-1111";
  const { spawns } = localMcpEntries(
    { servers: [{ name: "notes", keys: [{ name: "NOTES_TOKEN", box: {} as never }] }], keyId: "k" },
    defs,
    new Map([["notes", { NOTES_TOKEN: value }]]),
    () => ({}),
  );
  const none = tempDir("none-");
  dirs.push(none);
  spawns.set("broken", { command: path.join(none, "no-such-server"), args: [], env: {}, secrets: [] });
  const cwd = tempDir("agent-");
  dirs.push(cwd);
  const socketPath = path.join(tempDir("sock-"), "mcp.sock");
  const info: McpTaskInfo = { token: "bridge-token", missionId: "", running: false, idle: true, cwd, local: spawns };
  const bridge = new McpBridge({ socketPath, task: (id) => (id === "proc-0001" ? info : null) });
  closers.push(() => bridge.close());
  await bridge.listen();
  const env = { AGENTES_MCP_SOCKET: socketPath, AGENTES_MCP_TOKEN: "bridge-token" };

  // The args exactly as a turn's mcp.json has them (brain.ts): the name comes before --task.
  const notes = runnerMcp(["--relay-local", "notes", "--task", "proc-0001"], env);
  notes.child.stdin.write(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n`);
  await waitFor(() => notes.out().includes("\n"), 20_000);
  const answer = JSON.parse(notes.out().split("\n")[0] as string);
  expect(answer.got).toContain('"initialize"');
  expect(answer.token).toBe("[secret:NOTES_TOKEN]");
  notes.child.stdin.end();
  expect(await notes.exit).toBe(0);

  // A server that can't start, or one this process doesn't have: an error the CLI logs, never an MCP server.
  for (const [name, why] of [
    ["broken", "didn't start"],
    ["tracker", "Not allowed"],
  ] as const) {
    const relay = runnerMcp(["--relay-local", name, "--task", "proc-0001"], env);
    relay.child.stdin.write(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n`);
    expect(await relay.exit).toBe(1);
    expect(relay.out()).toBe("");
    expect(relay.err()).toContain(why);
  }
}, 60_000);

test("hiding catches a value JSON escaped", () => {
  const hide = hidden([{ name: "K", value: 'a"b\\c-1234' }]);
  expect(hide(JSON.stringify({ v: 'a"b\\c-1234' }))).toBe('{"v":"[secret:K]"}');
});

test("hidden tools: deny rules by Claude Code's names, a process of their own, and every tool the owner picks from", () => {
  const turn = {
    servers: [
      { name: "team.notes", hidden: ["delete_all", "not a tool"] },
      { name: "mail" },
      { name: "gone", hidden: ["x"] },
    ],
  };
  // Only servers the turn loads; a name that isn't a tool's is dropped.
  expect(hiddenToolRules(turn, ["team.notes", "mail"])).toEqual(["mcp__team_notes__delete_all"]);
  expect(localSignature(turn, undefined)).not.toEqual(
    localSignature({ servers: [{ name: "team.notes" }, { name: "mail" }, { name: "gone", hidden: ["x"] }] }, undefined),
  );
  const init = { tools: ["Read", "mcp__agentes__post_message", "mcp__team_notes__search", "mcp__mail__send"] };
  expect(localToolsOf(init, turn, ["team.notes", "mail"])).toEqual({
    "team.notes": ["delete_all", "search"],
    mail: ["send"],
  });
  // A server that didn't start lists nothing: what was seen of it stays.
  expect(localToolsOf({ tools: ["Read"] }, turn, ["mail"])).toEqual({});

  const home = tempDir("local-tools-");
  dirs.push(home);
  const file = path.join(home, "local-mcp-tools.json");
  const seen = new LocalToolsSeen(file);
  expect(seen.note({ mail: ["send"] })).toBe(true);
  expect(seen.note({ mail: ["send"] })).toBe(false);
  // Kept across a restart, and reported with the servers the computer has.
  expect(
    new LocalToolsSeen(file).add([
      { name: "mail", type: "stdio" },
      { name: "other", type: "http" },
    ]),
  ).toEqual([
    { name: "mail", type: "stdio", tools: ["send"] },
    { name: "other", type: "http" },
  ]);
  expect(parseLocalMcpServers([{ name: "mail", type: "stdio", tools: ["send", "bad name", "send"] }])).toEqual([
    { name: "mail", type: "stdio", tools: ["send"] },
  ]);
});
