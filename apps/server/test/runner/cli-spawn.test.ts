import { expect, test } from "bun:test";
import { brainProfileLaunch, claudeBrainArgs } from "../../runner/brain";
import {
  CLAUDE_MODELS_ARGS,
  cliSpawn,
  envValue,
  execResult,
  findOnWindowsPath,
  launcherNodeMissing,
  npmNativeLauncher,
  windowsShell,
  winQuote,
} from "../../runner/executors";

/**
 * How a Windows program splits its command line back into argv (the C runtime's rules, as `claude.exe` and `node.exe`
 * read it): whitespace separates outside quotes; 2n backslashes before a quote are n and the quote opens or closes,
 * 2n+1 are n and a literal quote; `""` inside quotes is a literal quote; any other backslash is itself.
 */
function splitWindows(line: string): string[] {
  const out: string[] = [];
  let arg = "";
  let quoted = false;
  let started = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\") {
      let n = 0;
      while (line[i + n] === "\\") n++;
      if (line[i + n] === '"') {
        arg += "\\".repeat(Math.floor(n / 2));
        if (n % 2) {
          arg += '"';
          i += n;
        } else i += n - 1;
      } else {
        arg += "\\".repeat(n);
        i += n - 1;
      }
      started = true;
    } else if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        arg += '"';
        i++;
      } else quoted = !quoted;
      started = true;
    } else if ((c === " " || c === "\t") && !quoted) {
      if (started) out.push(arg);
      arg = "";
      started = false;
    } else {
      arg += c;
      started = true;
    }
  }
  if (started) out.push(arg);
  return out;
}

test("each argument on cmd.exe's line comes back as it was: empty, with spaces, backslashes, quotes or & |", () => {
  const args = [
    "",
    "--setting-sources",
    "",
    "--tools",
    "Bash,Read,Edit",
    "C:\\Users\\Some User\\.agentes\\system.md",
    "C:\\work\\project\\",
    'say "hi"',
    'a\\"b',
    "x & y | z",
  ];
  expect(splitWindows(args.map(winQuote).join(" "))).toEqual(args);
  expect(winQuote("")).toBe('""');
  expect(winQuote("C:\\dir\\")).toBe('"C:\\dir\\\\"');
});

/** A Windows PATH as the runner reads it: npm's folder, a relative entry, a quoted one, System32. */
const PATH_WIN =
  'C:\\Users\\user\\AppData\\Roaming\\npm;relative\\bin;"C:\\Program Files\\nodejs";C:\\Windows\\System32';
const NPM_SHIM = "C:\\Users\\user\\AppData\\Roaming\\npm\\claude.cmd";
const has =
  (...files: string[]) =>
  (file: string) =>
    files.includes(file);

/** What a CLI that can't start on Windows runs instead: cmd.exe ending with its not found code, nothing else. */
const NOT_FOUND = {
  file: windowsShell(),
  args: ["/d", "/c", "exit", "9009"],
  env: { NoDefaultCurrentDirectoryInExePath: "1" },
};

/** npm's launcher for a Node script (`claude.cmd` of `npm i -g`), as npm writes it. */
const NODE_SHIM = [
  "@ECHO off",
  "GOTO start",
  ":find_dp0",
  "SET dp0=%~dp0",
  "EXIT /b",
  ":start",
  "SETLOCAL",
  "CALL :find_dp0",
  "",
  'IF EXIST "%dp0%\\node.exe" (',
  '  SET "_prog=%dp0%\\node.exe"',
  ") ELSE (",
  '  SET "_prog=node"',
  "  SET PATHEXT=%PATHEXT:;.JS;=;%",
  ")",
  "",
  'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*',
  "",
].join("\r\n");

test("on Windows a Node script's launcher with no node to run ends as not found, whatever language cmd.exe speaks", () => {
  const args = ["-p", "--output-format", "stream-json"];
  const read = (file: string) => (file === NPM_SHIM ? NODE_SHIM : null);
  const nodeOnPath = "C:\\Program Files\\nodejs\\node.exe";
  const ownNode = "C:\\Users\\user\\AppData\\Roaming\\npm\\node.exe";
  // cmd.exe would say "'node' is not recognized…" in the system's language, and end with exit 1.
  expect(cliSpawn(["claude"], args, PATH_WIN, "win32", { exists: has(NPM_SHIM), read })).toEqual(NOT_FOUND);
  // A node on the PATH, or next to the launcher: the launcher runs.
  for (const node of [nodeOnPath, ownNode]) {
    const run = cliSpawn(["claude"], args, PATH_WIN, "win32", { exists: has(NPM_SHIM, node), read });
    expect(splitWindows((run.args[4] ?? "").slice(1, -1))).toEqual([NPM_SHIM, ...args]);
  }
  // pnpm's launcher names it as `%~dp0\node.exe`; one that names no node (hand-written) is never second-guessed.
  const pnpm =
    '@IF EXIST "%~dp0\\node.exe" (\r\n  "%~dp0\\node.exe" "%~dp0\\cli.js" %*\r\n) ELSE (\r\n  node "%~dp0\\cli.js" %*\r\n)';
  expect(launcherNodeMissing(NPM_SHIM, PATH_WIN, "", () => pnpm, has(NPM_SHIM))).toBe(true);
  expect(launcherNodeMissing(NPM_SHIM, PATH_WIN, "", () => "@echo off\r\nbun x claude %*", has(NPM_SHIM))).toBe(false);
  expect(launcherNodeMissing(NPM_SHIM, PATH_WIN, "", () => null, has(NPM_SHIM))).toBe(false);
});

test("on Windows a CLI is found on the PATH, never in the current folder; a .cmd runs through cmd.exe, every argument quoted", () => {
  const args = ["-p", "--setting-sources", "", "--tools", "Bash,Read", "--add-dir", "C:\\Users\\Some User\\work"];
  const win = cliSpawn(["claude"], args, PATH_WIN, "win32", { exists: has(NPM_SHIM) });
  expect(win.file).toBe(windowsShell());
  expect(win.windowsVerbatimArguments).toBe(true);
  expect(win.args.slice(0, 4)).toEqual(["/d", "/v:off", "/s", "/c"]);
  // Neither cmd.exe nor the launcher (npm's runs a bare `node`) looks for a program in the current folder.
  expect(win.env).toEqual({ NoDefaultCurrentDirectoryInExePath: "1" });
  // `/s` drops the outer quotes; what's left is the launcher's full path and the argv, the empty one still there.
  const line = win.args[4] ?? "";
  expect(line.startsWith('"') && line.endsWith('"')).toBe(true);
  expect(splitWindows(line.slice(1, -1))).toEqual([NPM_SHIM, ...args]);

  // An .exe starts as it is, no shell: the first PATH folder that has the name wins, .exe before .cmd in one folder.
  // It may be a launcher too (Bun's run a bare `node`): nothing looked up in the current folder either.
  const exe = "C:\\Program Files\\nodejs\\claude.exe";
  expect(
    cliSpawn(["claude"], args, PATH_WIN, "win32", { exists: has(exe, "C:\\Windows\\System32\\claude.cmd") }),
  ).toEqual({
    file: exe,
    args,
    env: { NoDefaultCurrentDirectoryInExePath: "1" },
  });
  const sameFolder = NPM_SHIM.replace(/\.cmd$/, ".exe");
  expect(cliSpawn(["claude"], args, PATH_WIN, "win32", { exists: has(NPM_SHIM, sameFolder) }).file).toBe(sameFolder);

  // Not on the PATH (a relative PATH entry isn't read): cmd.exe's not found, exit 9009 in every system language.
  const missing = cliSpawn(["claude"], args, PATH_WIN, "win32", { exists: (f) => f.startsWith("relative") });
  expect(missing).toEqual(NOT_FOUND);

  // A launcher and what it runs: no shell, argv as given.
  const launcher = cliSpawn(["C:\\agentes\\bun.exe", "C:\\agentes\\claude.js"], args, undefined, "win32");
  expect(launcher).toEqual({ file: "C:\\agentes\\bun.exe", args: ["C:\\agentes\\claude.js", ...args] });

  const posix = cliSpawn(["/usr/local/bin/claude"], args, undefined, "linux");
  expect(posix).toEqual({ file: "/usr/local/bin/claude", args });
});

test("a turn on the computer's own key reaches Claude Code on Windows with --setting-sources empty, then --tools", () => {
  const args = claudeBrainArgs({
    session: "00000000-0000-4000-8000-000000000000",
    resume: false,
    model: "example-model",
    ...brainProfileLaunch("work", false),
  });
  const i = args.indexOf("--setting-sources");
  expect(args.slice(i, i + 3)).toEqual(["--setting-sources", "", "--tools"]);

  const win = cliSpawn(["claude"], args, PATH_WIN, "win32", { exists: has(NPM_SHIM) });
  const line = (win.args[4] ?? "").slice(1, -1);
  // cmd.exe: every argument sits inside a quoted pair; only the spaces between them are outside, so & | < > ^ stay text.
  expect(line.replace(/"[^"]*"/g, "").trim()).toBe("");
  // npm's launcher hands `%*` on as written; Node's C runtime splits it back into the same argv.
  expect(line).toContain('"--setting-sources" "" "--tools"');
  expect(splitWindows(line)).toEqual([NPM_SHIM, ...args]);
});

test("the model-list probe reaches Claude Code on Windows whole: no settings and no MCP servers, no empty argument", () => {
  expect(CLAUDE_MODELS_ARGS).toContain("--strict-mcp-config");
  expect(CLAUDE_MODELS_ARGS).not.toContain("--mcp-config");
  expect(CLAUDE_MODELS_ARGS).not.toContain("");
  for (const exists of [has(NPM_SHIM), has(NPM_SHIM.replace(/\.cmd$/, ".exe"))]) {
    const win = cliSpawn(["claude"], CLAUDE_MODELS_ARGS, PATH_WIN, "win32", { exists });
    const argv = win.windowsVerbatimArguments ? splitWindows((win.args[4] ?? "").slice(1, -1)).slice(1) : win.args;
    expect(argv.slice(-2)).toEqual(["--strict-mcp-config", "--setting-sources="]);
  }
});

test("the Windows lookup: PATHEXT's runnable extensions in its order, quoted and relative entries, full paths", () => {
  expect(findOnWindowsPath("codex", "C:\\a;C:\\b", "", has("C:\\b\\codex.exe", "C:\\a\\codex.cmd"))).toBe(
    "C:\\a\\codex.cmd",
  );
  // A script host's extension is never picked, whatever PATHEXT lists first.
  expect(findOnWindowsPath("codex", "C:\\a", ".JS;.VBS;.CMD", has("C:\\a\\codex.js", "C:\\a\\codex.cmd"))).toBe(
    "C:\\a\\codex.cmd",
  );
  expect(findOnWindowsPath("codex", ".;relative;bin\\\\x;C:", "", () => true)).toBeNull();
  expect(findOnWindowsPath("codex", '"C:\\Program Files\\x"', "", has("C:\\Program Files\\x\\codex.exe"))).toBe(
    "C:\\Program Files\\x\\codex.exe",
  );
  expect(findOnWindowsPath("C:\\tools\\codex", "", "", has("C:\\tools\\codex.exe"))).toBe("C:\\tools\\codex.exe");
  expect(findOnWindowsPath("C:\\tools\\codex.exe", "", "", has("C:\\tools\\codex.exe"))).toBe("C:\\tools\\codex.exe");
  // cmd.exe by its full path.
  expect(windowsShell({ ComSpec: "C:\\WINDOWS\\system32\\cmd.exe" })).toBe("C:\\WINDOWS\\system32\\cmd.exe");
  expect(windowsShell({ ComSpec: "cmd.exe", SystemRoot: "D:\\Win" })).toBe("D:\\Win\\System32\\cmd.exe");
  // Windows reads a variable whatever its case.
  expect(envValue({ Path: "C:\\x" }, "PATH", "win32")).toBe("C:\\x");
  expect(envValue({ Path: "C:\\x", PATH: "C:\\y" }, "PATH", "win32")).toBe("C:\\y");
  expect(envValue({ Path: "/x" }, "PATH", "linux")).toBeUndefined();
});

/** npm's launcher for a package whose `bin` is a native binary (OpenCode's `bin/opencode.exe`), as npm writes it. */
const NATIVE_SHIM = [
  "@ECHO off",
  "GOTO start",
  ":find_dp0",
  "SET dp0=%~dp0",
  "EXIT /b",
  ":start",
  "SETLOCAL",
  "CALL :find_dp0",
  '"%dp0%\\node_modules\\opencode-ai\\bin\\opencode.exe"   %*',
  "",
].join("\r\n");

test("npm's launcher for a native binary starts that binary directly; a Node script's still runs through cmd.exe", () => {
  const dir = "C:\\Users\\p\\AppData\\Roaming\\npm";
  const shim = `${dir}\\opencode.cmd`;
  const exe = `${dir}\\node_modules\\opencode-ai\\bin\\opencode.exe`;
  const read = (file: string) => (file === shim ? NATIVE_SHIM : null);
  expect(npmNativeLauncher(shim, read, (f) => f === exe)).toBe(exe);
  // The binary it names isn't there (a broken install): cmd.exe, which says so.
  expect(npmNativeLauncher(shim, read, () => false)).toBeNull();
  // Out of its folder, not npm's preamble, a Node script's launcher, not a .cmd: never.
  const outside = NATIVE_SHIM.replace("node_modules\\opencode-ai", "..\\..\\evil");
  expect(
    npmNativeLauncher(
      shim,
      () => outside,
      () => true,
    ),
  ).toBeNull();
  expect(
    npmNativeLauncher(
      shim,
      () => NATIVE_SHIM.replace("@ECHO off", "@echo on"),
      () => true,
    ),
  ).toBeNull();
  const nodeScript = NATIVE_SHIM.replace(/"%dp0%.*$/m, '"%_prog%"  "%dp0%\\node_modules\\codex\\bin\\codex.js" %*');
  expect(
    npmNativeLauncher(
      shim,
      () => nodeScript,
      () => true,
    ),
  ).toBeNull();
  expect(npmNativeLauncher(`${dir}\\opencode.bat`, read, () => true)).toBeNull();

  // On the PATH: OpenCode starts as its binary, its argv as given, no shell between.
  const path = `${dir};C:\\Windows\\System32`;
  expect(cliSpawn(["opencode"], ["acp"], path, "win32", { exists: (f) => f === shim || f === exe, read })).toEqual({
    file: exe,
    args: ["acp"],
    env: { NoDefaultCurrentDirectoryInExePath: "1" },
  });
  expect(
    cliSpawn(["codex"], ["exec"], path, "win32", { exists: (f) => f === `${dir}\\codex.cmd`, read: () => nodeScript })
      .file,
  ).toBe(windowsShell());
});

test("a look killed past its time limit couldn't tell, even where the runtime reports an exit code (Windows)", () => {
  // Bun on Windows: `TerminateProcess` leaves exit code 1 on the killed process, and `execFile` reports it.
  const killed = execResult({ code: 1, killed: true, signal: null }, "", "");
  expect(killed.status).toBeNull();
  expect(killed.error).toBeDefined();
  expect(execResult({ code: null, killed: true, signal: "SIGTERM" }, "", "").status).toBeNull();
  // A CLI that ran and failed says so with its exit code and its words.
  expect(execResult({ code: 1, killed: false }, "", "Error: boom\n")).toEqual({
    status: 1,
    stdout: "",
    stderr: "Error: boom\n",
  });
  expect(execResult(null, "opencode 1.19.6\n", "")).toEqual({ status: 0, stdout: "opencode 1.19.6\n" });
});
