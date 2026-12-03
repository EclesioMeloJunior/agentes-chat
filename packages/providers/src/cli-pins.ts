import { cliVersionAtLeast } from "./plans";

/**
 * The one way a computer gets its coding CLIs (ADR 0228 §6): pure data, served by the server to every runner
 * (`clis.pins`, `CLI_COPIES_PROTOCOL`) and built into the runner for an older server or none. For each CLI, one
 * version and each system's build at the vendor's own address, with the vendor's hash of it (or, where the vendor
 * publishes none, the one we took when pinning it). A runner runs the person's own copy at this version or newer;
 * otherwise it fetches this build on demand, checks the hash, keeps it in its own folder and runs that one, never
 * touching the person's. `scripts/cli-pins.ts` rewrites the list from the vendors' latest stable releases (the
 * `cli-pins` workflow, daily, as a pull request).
 */
/**
 * The seven coding CLIs, and Git for Windows' portable build (`git`), which Claude Code needs on Windows for its shell
 * (Git Bash) and the runner fetches like a CLI there.
 */
export type PinCli = "claude" | "codex" | "cursor" | "opencode" | "grok" | "antigravity" | "devin" | "git";

export const PIN_CLIS: readonly PinCli[] = [
  "claude",
  "codex",
  "cursor",
  "opencode",
  "grok",
  "antigravity",
  "devin",
  "git",
];

/** A system the runner fetches for: `<os>-<cpu>`, `-musl` on a Linux with musl's libc. */
export type PinPlatform =
  | "darwin-arm64"
  | "darwin-x64"
  | "linux-x64"
  | "linux-arm64"
  | "linux-x64-musl"
  | "linux-arm64-musl"
  | "win32-x64"
  | "win32-arm64";

export const PIN_PLATFORMS: readonly PinPlatform[] = [
  "darwin-arm64",
  "darwin-x64",
  "linux-x64",
  "linux-arm64",
  "linux-x64-musl",
  "linux-arm64-musl",
  "win32-x64",
  "win32-arm64",
];

export interface CliBuild {
  /** The vendor's own https address of this build. */
  url: string;
  hash: { algorithm: "sha256" | "sha512"; value: string };
  /** `file`: the download is the program itself; else an archive unpacked into the copy's folder. */
  archive: "file" | "tar.gz" | "zip";
  /** Leading folders dropped while unpacking (a package whose files sit under one top folder). */
  strip?: number;
  /** The program, relative to the copy's folder (the file's own name for `file`). */
  executable: string;
  /**
   * Files the program is started with, before its own arguments, relative to the copy's folder: Cursor's Windows
   * package is `node.exe` and its `index.js` (its `.cmd` launcher goes through cmd.exe and PowerShell, whose command
   * line is too short for a prompt and requotes it).
   */
  launch?: string[];
  /**
   * The program is made from this file of the package after unpacking (a copy): MinGit ships GNU bash as
   * `usr/bin/sh.exe` only, and bash started as `sh` runs in POSIX mode.
   */
  from?: string;
}

export interface CliPin {
  version: string;
  builds: Partial<Record<PinPlatform, CliBuild>>;
}

export type CliPins = Record<PinCli, CliPin>;

/**
 * What keeps each CLI from updating itself while the runner runs it, set on every process the runner starts: a copy
 * that replaced itself mid-turn would no longer be the one checked, and the person's own updates through its own
 * updater, outside agentes.chat.
 */
export const CLI_NO_SELF_UPDATE: Readonly<Record<string, string>> = {
  DISABLE_AUTOUPDATER: "1",
  OPENCODE_DISABLE_AUTOUPDATE: "true",
  GROK_DISABLE_AUTOUPDATER: "1",
  AGY_CLI_DISABLE_AUTO_UPDATE: "true",
};

const sha256 = (value: string) => ({ algorithm: "sha256" as const, value });
const sha512 = (value: string) => ({ algorithm: "sha512" as const, value });

/**
 * Sources: Claude Code's `manifest.json` per version (sha256, what its installer checks); Codex's release
 * `codex-package_SHA256SUMS` (its Linux packages are musl builds, run on any libc); OpenCode's release assets' sha256;
 * Cursor's and Grok's builds, which come with no published hash, hashed when pinned; the Antigravity CLI's manifests
 * per platform, the ones its installers read (sha512); the Devin CLI's `manifest.json`, the one its installer reads
 * (sha256); MinGit's release assets' sha256. Six of the seven have a build for Windows (ADR 0228 §6); the Devin CLI's
 * Windows builds are left out, since there it doesn't read an account's folder as its home (ADR 0253), and a computer
 * brain with no build for a system doesn't run there (`brainRunsOn`). No build: the runner can't fetch that CLI there
 * and the apps say so (`cli_outdated`, `not_installed`).
 */
export const CLI_PINS: CliPins = {
  claude: {
    version: "2.1.332",
    builds: {
      "darwin-arm64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.332/darwin-arm64/claude",
        hash: sha256("5b8214f8f082f3187420b27b4063b9b4f4d9412cd66ea436d6d1966ad582700f"),
        archive: "file",
        executable: "claude",
      },
      "darwin-x64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.332/darwin-x64/claude",
        hash: sha256("3ceb285194091d45b150561ac5d58ab5a58cddcdc6d086f883039a652c037cfa"),
        archive: "file",
        executable: "claude",
      },
      "linux-x64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.332/linux-x64/claude",
        hash: sha256("a2df1f41bb00250992926420d0063f89b127cb81abdd284dbefb80c50ff1d026"),
        archive: "file",
        executable: "claude",
      },
      "linux-arm64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.332/linux-arm64/claude",
        hash: sha256("50c305fcb8912851ce774429131d94ed6f84edbe3d8d0ed7a59dade5d893acc0"),
        archive: "file",
        executable: "claude",
      },
      "linux-x64-musl": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.332/linux-x64-musl/claude",
        hash: sha256("81f466623d672aed9504ad29b8bb2f240b24f3cc05c255054649250720a1900f"),
        archive: "file",
        executable: "claude",
      },
      "linux-arm64-musl": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.332/linux-arm64-musl/claude",
        hash: sha256("122dd3751257a9e769d8c08b19d16e45f3e86c43a09e18d7182fc01c81143246"),
        archive: "file",
        executable: "claude",
      },
      "win32-x64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.332/win32-x64/claude.exe",
        hash: sha256("e6652f9170a07df45f1db3e0520f1df0f7b385181ff74f70f49398a67b5fd320"),
        archive: "file",
        executable: "claude.exe",
      },
      "win32-arm64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.332/win32-arm64/claude.exe",
        hash: sha256("3e5f5a60279364592f2be7b35a7812f8474e5c8ac809203ceb0a4b12bcd02f32"),
        archive: "file",
        executable: "claude.exe",
      },
    },
  },
  codex: {
    version: "0.173.0",
    builds: {
      "darwin-arm64": {
        url: "https://github.com/openai/codex/releases/download/rust-v0.173.0/codex-package-aarch64-apple-darwin.tar.gz",
        hash: sha256("128aac3bc103ec9bceb98245b3354d3feb064291d80ee4895753b9174ef6e13c"),
        archive: "tar.gz",
        executable: "bin/codex",
      },
      "darwin-x64": {
        url: "https://github.com/openai/codex/releases/download/rust-v0.173.0/codex-package-x86_64-apple-darwin.tar.gz",
        hash: sha256("9e8538d101268d503e3659beb38ffc77d07cae583e46cfdda7d897ca21d780c6"),
        archive: "tar.gz",
        executable: "bin/codex",
      },
      "linux-x64": {
        url: "https://github.com/openai/codex/releases/download/rust-v0.173.0/codex-package-x86_64-unknown-linux-musl.tar.gz",
        hash: sha256("9ea3669c8878de6578d8ad86653362d9f06b2bc285247a15857a7f845ce13dec"),
        archive: "tar.gz",
        executable: "bin/codex",
      },
      "linux-x64-musl": {
        url: "https://github.com/openai/codex/releases/download/rust-v0.173.0/codex-package-x86_64-unknown-linux-musl.tar.gz",
        hash: sha256("9ea3669c8878de6578d8ad86653362d9f06b2bc285247a15857a7f845ce13dec"),
        archive: "tar.gz",
        executable: "bin/codex",
      },
      "linux-arm64": {
        url: "https://github.com/openai/codex/releases/download/rust-v0.173.0/codex-package-aarch64-unknown-linux-musl.tar.gz",
        hash: sha256("607daed39194a57a0ce487e8dd201004c7648e2a07e7bda7d03a275f03e1a24c"),
        archive: "tar.gz",
        executable: "bin/codex",
      },
      "linux-arm64-musl": {
        url: "https://github.com/openai/codex/releases/download/rust-v0.173.0/codex-package-aarch64-unknown-linux-musl.tar.gz",
        hash: sha256("607daed39194a57a0ce487e8dd201004c7648e2a07e7bda7d03a275f03e1a24c"),
        archive: "tar.gz",
        executable: "bin/codex",
      },
      "win32-x64": {
        url: "https://github.com/openai/codex/releases/download/rust-v0.173.0/codex-package-x86_64-pc-windows-msvc.tar.gz",
        hash: sha256("898c1f28feb61d663993a101c2f63c6880fa8922e87e0933cfa3e88f7479f9c0"),
        archive: "tar.gz",
        executable: "bin/codex.exe",
      },
      "win32-arm64": {
        url: "https://github.com/openai/codex/releases/download/rust-v0.173.0/codex-package-aarch64-pc-windows-msvc.tar.gz",
        hash: sha256("4c845565626fd8d679e57c91c5af10db175b007e384cea67faed229bf2e3e94d"),
        archive: "tar.gz",
        executable: "bin/codex.exe",
      },
    },
  },
  cursor: {
    version: "2026.12.02-8b70b6c",
    builds: {
      "darwin-arm64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-8b70b6c/darwin/arm64/agent-cli-package.tar.gz",
        hash: sha256("3f97cc775aa5547f37fcab37e80c8ca76c6db729c9df278c10ef351227f26547"),
        archive: "tar.gz",
        strip: 1,
        executable: "cursor-agent",
      },
      "darwin-x64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-8b70b6c/darwin/x64/agent-cli-package.tar.gz",
        hash: sha256("8440237f45efb484e84077d4de4c7294f2f0b5b7a90fc959f956f81d556dafa3"),
        archive: "tar.gz",
        strip: 1,
        executable: "cursor-agent",
      },
      "linux-x64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-8b70b6c/linux/x64/agent-cli-package.tar.gz",
        hash: sha256("bdc477a892e6547e905cf4b3bbaca5fcd2c5883f60bff15af97eeb7a740d3553"),
        archive: "tar.gz",
        strip: 1,
        executable: "cursor-agent",
      },
      "linux-arm64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-8b70b6c/linux/arm64/agent-cli-package.tar.gz",
        hash: sha256("716f0f243dc10201a239497494eafbefeabed5b7ec6d78e72235c2bb20a4d933"),
        archive: "tar.gz",
        strip: 1,
        executable: "cursor-agent",
      },
      "win32-x64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-8b70b6c/windows/x64/agent-cli-package.zip",
        hash: sha256("4a37354962f50026a675525447b6c987638a95a8677b96ff88f62700061b6062"),
        archive: "zip",
        strip: 1,
        executable: "node.exe",
        launch: ["index.js"],
      },
      "win32-arm64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-8b70b6c/windows/arm64/agent-cli-package.zip",
        hash: sha256("86e967b6e1d4aad151a9b2de8746711d9ed6526a512a129378b22e82c0dc8192"),
        archive: "zip",
        strip: 1,
        executable: "node.exe",
        launch: ["index.js"],
      },
    },
  },
  opencode: {
    version: "1.19.6",
    builds: {
      "darwin-arm64": {
        url: "https://github.com/anomalyco/opencode/releases/download/v1.19.6/opencode-darwin-arm64.zip",
        hash: sha256("c0be3f34dde2fdcb31b25120f303c6ed5b69b828f16e5e0fbecff21a882adda1"),
        archive: "zip",
        executable: "opencode",
      },
      "darwin-x64": {
        url: "https://github.com/anomalyco/opencode/releases/download/v1.19.6/opencode-darwin-x64.zip",
        hash: sha256("39aabb10005059f80f007a119a33405dcd46325300993eb6cbcc961c7243dd31"),
        archive: "zip",
        executable: "opencode",
      },
      "linux-x64": {
        url: "https://github.com/anomalyco/opencode/releases/download/v1.19.6/opencode-linux-x64.tar.gz",
        hash: sha256("47734e08968b30cc22a0bffb6d9feeed76ad4aa743213a12122040392d09a057"),
        archive: "tar.gz",
        executable: "opencode",
      },
      "linux-arm64": {
        url: "https://github.com/anomalyco/opencode/releases/download/v1.19.6/opencode-linux-arm64.tar.gz",
        hash: sha256("5b68c1f4c5e75b4134e664cc8f36d634d64208d4fcfe5bcf3b48bab699c2dbac"),
        archive: "tar.gz",
        executable: "opencode",
      },
      "linux-x64-musl": {
        url: "https://github.com/anomalyco/opencode/releases/download/v1.19.6/opencode-linux-x64-musl.tar.gz",
        hash: sha256("2a22da39d0b69681272f4daeb51316244eda5c3d606d9e507d61bbf5c1b868a2"),
        archive: "tar.gz",
        executable: "opencode",
      },
      "linux-arm64-musl": {
        url: "https://github.com/anomalyco/opencode/releases/download/v1.19.6/opencode-linux-arm64-musl.tar.gz",
        hash: sha256("45407388777dfc1894591c9727c169f202ad92c75757038950630a0fbb12ca97"),
        archive: "tar.gz",
        executable: "opencode",
      },
      "win32-x64": {
        url: "https://github.com/anomalyco/opencode/releases/download/v1.19.6/opencode-windows-x64.zip",
        hash: sha256("fa31c9ec0bac7611ab12699ef8e2fc4c173fb95ac977b09b189b255b8f559bcc"),
        archive: "zip",
        executable: "opencode.exe",
      },
      "win32-arm64": {
        url: "https://github.com/anomalyco/opencode/releases/download/v1.19.6/opencode-windows-arm64.zip",
        hash: sha256("dc72cf0cc9d5b434607e83efc4d172b19020bbc749842681fa195a4c051a4deb"),
        archive: "zip",
        executable: "opencode.exe",
      },
    },
  },
  grok: {
    version: "1.0.100",
    builds: {
      "darwin-arm64": {
        url: "https://x.ai/cli/grok-1.0.100-macos-aarch64",
        hash: sha256("e35c309dcda56476eb8866ed1e675e17b0d461a14d917734384ee368683ca68b"),
        archive: "file",
        executable: "grok",
      },
      "darwin-x64": {
        url: "https://x.ai/cli/grok-1.0.100-macos-x86_64",
        hash: sha256("f6764ee9cf4e02afd0943c77fb77c68aa65973353021d639601720a2f9c9d576"),
        archive: "file",
        executable: "grok",
      },
      "linux-x64": {
        url: "https://x.ai/cli/grok-1.0.100-linux-x86_64",
        hash: sha256("0d124621fd4e6fa9267fb9983779c037d9df0a4b47b0acc23724c9cae5924cba"),
        archive: "file",
        executable: "grok",
      },
      "linux-arm64": {
        url: "https://x.ai/cli/grok-1.0.100-linux-aarch64",
        hash: sha256("a23eaf7042b7858cecd01435e08e8bf5ffcfffc2e05325e68e2c9bfa10a111bd"),
        archive: "file",
        executable: "grok",
      },
      "win32-x64": {
        url: "https://x.ai/cli/grok-1.0.100-windows-x86_64.exe",
        hash: sha256("c80574bea568901229ebb7f4a48e9b9f2e0cf1ac20b4b1d0175a63fa8e8a5692"),
        archive: "file",
        executable: "grok.exe",
      },
      "win32-arm64": {
        url: "https://x.ai/cli/grok-1.0.100-windows-aarch64.exe",
        hash: sha256("4e580b0349256b9773c86cefca8eeadcd478c09766034f3af82bd0e590333466"),
        archive: "file",
        executable: "grok.exe",
      },
    },
  },
  antigravity: {
    version: "1.5.22",
    builds: {
      "darwin-arm64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.22-5241614164164608/darwin-arm/cli_mac_arm64.tar.gz",
        hash: sha512("0c48778d90b3e30b90d037e5049b359f4b74c90b63bf080d68f3362808a948aaf09e5476ad114b962c0135a5a6c91a1490228266bf406d5b5d3d0aee423e2f80"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "darwin-x64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.22-5241614164164608/darwin-x64/cli_mac_x64.tar.gz",
        hash: sha512("abc9a0c92e8df23b5635fb61bd08e947d0fa333f1cc5719e24e195b54f0fae769984c4ba41607dd6c9db5c92dda2c43725daaabdf2b0b7d6fd410c42cdd18e11"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "linux-x64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.22-5241614164164608/linux-x64/cli_linux_x64.tar.gz",
        hash: sha512("eeaee801572073a8fa8c1b9faaac62fd2d7e9b76e8b9bd27d5f14707cfa5c64ee8661e08e57ebba8a25efe0714c5fe9d029a29e0412c352eb6714c9699d1fb35"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "linux-arm64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.22-5241614164164608/linux-arm/cli_linux_arm64.tar.gz",
        hash: sha512("c42f8dbf045f4041634155bcc42ad8297cbe34bf6c3e08da87cb31d9b857556496dc6bb06c57ada81e6010457c750008bacd7a4d6d599b3c951870681a857f2b"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "linux-x64-musl": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.22-5241614164164608/linux-x64-musl/cli_linux_x64_musl.tar.gz",
        hash: sha512("7132d26c34b69040f63a5e73416c747a21426a7fc8b63ffd8b0c48c9b15aa01865a4e34087cbee3440f778e3c63e64fd0e9ff8a2aa7bf116c841f8eb37eda2dc"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "linux-arm64-musl": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.22-5241614164164608/linux-arm-musl/cli_linux_arm64_musl.tar.gz",
        hash: sha512("12e6f0980b8a60e7af070297667f97f0874340eb4c35593cc3a82229bcfe7ea7680c628aa3619ce71e4ec7c3877242dcdeda4a8c77675d61b437478994267314"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "win32-x64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.22-5241614164164608/windows-x64/cli_windows_x64.exe",
        hash: sha512("635c1024383e3779f3590a0e4462bc9ff1585c2eec4d6090f60ae5652f3a3b72d176449fbb064ec303e8c5df8785f8c7296fa85744ec929af334075b55f9b824"),
        archive: "file",
        executable: "agy.exe",
      },
      "win32-arm64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.22-5241614164164608/windows-arm/cli_windows_arm64.exe",
        hash: sha512("95f28846a86383372c2315832e38270ad51a998f38f01ba232bea42b075c221e114a825e4bd8b9f0a00b42ddf5d8117af4800a3b0190fb8ab58264f2fc74b676"),
        archive: "file",
        executable: "agy.exe",
      },
    },
  },
  devin: {
    version: "3000.16.11",
    builds: {
      "darwin-arm64": {
        url: "https://static.devin.ai/cli/3000.16.11/devin-3000.16.11-aarch64-apple-darwin.tar.gz",
        hash: sha256("3bd0baf7150ee0205d251ee0e0b8f58958aae2c7b64e0de0b28b1555550dbbea"),
        archive: "tar.gz",
        executable: "bin/devin",
      },
      "darwin-x64": {
        url: "https://static.devin.ai/cli/3000.16.11/devin-3000.16.11-x86_64-apple-darwin.tar.gz",
        hash: sha256("b07aaa3776eda95d3b65bcf3c79d1459f1f6686746262545543496aca96d660a"),
        archive: "tar.gz",
        executable: "bin/devin",
      },
      "linux-x64": {
        url: "https://static.devin.ai/cli/3000.16.11/devin-3000.16.11-x86_64-unknown-linux.tar.gz",
        hash: sha256("b63cb5a5f6e9fbd9405c97c5b3064c47fe6c86e5d3cab3e84b21538a36e893e8"),
        archive: "tar.gz",
        executable: "bin/devin",
      },
      "linux-arm64": {
        url: "https://static.devin.ai/cli/3000.16.11/devin-3000.16.11-aarch64-unknown-linux.tar.gz",
        hash: sha256("eb95587532582159881817e9e88487a01c9e8384240ccfe1636edc0dfe24c676"),
        archive: "tar.gz",
        executable: "bin/devin",
      },
      "linux-x64-musl": {
        url: "https://static.devin.ai/cli/3000.16.11/devin-3000.16.11-x86_64-unknown-linux.tar.gz",
        hash: sha256("b63cb5a5f6e9fbd9405c97c5b3064c47fe6c86e5d3cab3e84b21538a36e893e8"),
        archive: "tar.gz",
        executable: "bin/devin",
      },
      "linux-arm64-musl": {
        url: "https://static.devin.ai/cli/3000.16.11/devin-3000.16.11-aarch64-unknown-linux.tar.gz",
        hash: sha256("eb95587532582159881817e9e88487a01c9e8384240ccfe1636edc0dfe24c676"),
        archive: "tar.gz",
        executable: "bin/devin",
      },
    },
  },
  // Git for Windows' portable build (github.com/git-for-windows/git releases, their sha256), on Windows only: Claude
  // Code's shell there is Git Bash.
  git: {
    version: "2.56.1",
    builds: {
      "win32-x64": {
        url: "https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.1/MinGit-2.56.1-64-bit.zip",
        hash: sha256("4a92850b6e917da4fd010669b614b55dccf5b0ec333a534cc4be4700dfefdafd"),
        archive: "zip",
        executable: "usr/bin/bash.exe",
        from: "usr/bin/sh.exe",
      },
      "win32-arm64": {
        url: "https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.1/MinGit-2.56.1-arm64.zip",
        hash: sha256("96571e442e90523a90e5fd8661b4c4e43bc192910f3c6db938816e6955b4cc8c"),
        archive: "zip",
        executable: "usr/bin/bash.exe",
        from: "usr/bin/sh.exe",
      },
    },
  },
};

/** This system's name in the pins (`darwin-arm64`, `linux-x64-musl`…); null: a system no CLI is pinned for. */
export function pinPlatformOf(platform: string, arch: string, musl: boolean): PinPlatform | null {
  const cpu = arch === "x64" || arch === "amd64" ? "x64" : arch === "arm64" || arch === "aarch64" ? "arm64" : null;
  if (!cpu) return null;
  if (platform === "darwin") return `darwin-${cpu}`;
  if (platform === "linux") return musl ? `linux-${cpu}-musl` : `linux-${cpu}`;
  if (platform === "win32") return `win32-${cpu}`;
  return null;
}

/** The person's own copy runs when it is at the pinned version or newer (a line with no version never does). */
export const ownCopyServes = (pin: CliPin, versionLine: string | null | undefined) =>
  cliVersionAtLeast(versionLine, pin.version) === true;

const HEX = { sha256: /^[0-9a-f]{64}$/, sha512: /^[0-9a-f]{128}$/ } as const;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const SAFE_PATH = /^(?!\/)(?!.*\.\.)[\w.@/-]{1,120}$/;

/**
 * A pin list as the runner takes it from the wire: https addresses only, a well-formed hash, a relative program path
 * with no `..`. A CLI or build that doesn't pass is left out; null when nothing does.
 */
export function parseCliPins(v: unknown): Partial<CliPins> | null {
  if (!isObj(v)) return null;
  const out: Partial<CliPins> = {};
  for (const cli of PIN_CLIS) {
    const pin = v[cli];
    if (!isObj(pin) || typeof pin.version !== "string" || !/^[\w.+-]{1,60}$/.test(pin.version)) continue;
    if (!isObj(pin.builds)) continue;
    const builds: CliPin["builds"] = {};
    for (const platform of PIN_PLATFORMS) {
      const b = pin.builds[platform];
      if (!isObj(b) || typeof b.url !== "string" || !b.url.startsWith("https://") || b.url.length > 500) continue;
      const hash = b.hash;
      if (!isObj(hash) || (hash.algorithm !== "sha256" && hash.algorithm !== "sha512")) continue;
      if (typeof hash.value !== "string" || !HEX[hash.algorithm].test(hash.value)) continue;
      if (b.archive !== "file" && b.archive !== "tar.gz" && b.archive !== "zip") continue;
      if (typeof b.executable !== "string" || !SAFE_PATH.test(b.executable)) continue;
      const strip = typeof b.strip === "number" && Number.isInteger(b.strip) && b.strip >= 0 && b.strip <= 3;
      const launch = b.launch;
      if (
        launch !== undefined &&
        !(
          Array.isArray(launch) &&
          launch.length <= 4 &&
          launch.every((f) => typeof f === "string" && SAFE_PATH.test(f))
        )
      ) {
        continue;
      }
      if (b.from !== undefined && (typeof b.from !== "string" || !SAFE_PATH.test(b.from))) continue;
      builds[platform] = {
        url: b.url,
        hash: { algorithm: hash.algorithm, value: hash.value },
        archive: b.archive,
        executable: b.executable,
        ...(strip ? { strip: b.strip as number } : {}),
        ...(Array.isArray(launch) && launch.length ? { launch: launch as string[] } : {}),
        ...(typeof b.from === "string" ? { from: b.from } : {}),
      };
    }
    if (Object.keys(builds).length) out[cli] = { version: pin.version, builds };
  }
  return Object.keys(out).length ? out : null;
}
