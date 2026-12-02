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
    version: "2.1.331",
    builds: {
      "darwin-arm64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.331/darwin-arm64/claude",
        hash: sha256("4874591dc39bff1188921b82cbeb8a44e3a33b0f92c888b3d43639b9344101f7"),
        archive: "file",
        executable: "claude",
      },
      "darwin-x64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.331/darwin-x64/claude",
        hash: sha256("b5248771cfdcdb2907f7382b748590c976439daffb4bb1f32f2888fc12a06eba"),
        archive: "file",
        executable: "claude",
      },
      "linux-x64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.331/linux-x64/claude",
        hash: sha256("4c00839cf46beb2b38ec310105f2d538f7f9321fe46c636299b74bcab94626b1"),
        archive: "file",
        executable: "claude",
      },
      "linux-arm64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.331/linux-arm64/claude",
        hash: sha256("3e5afea76cf6ed53f42076d8b175c4ee3d9ab34cd9b90452da115d21ad0d5d31"),
        archive: "file",
        executable: "claude",
      },
      "linux-x64-musl": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.331/linux-x64-musl/claude",
        hash: sha256("731c86a34566a159eafcf612ecbf2263f70e46519919dd078a0b6fda0d0241a9"),
        archive: "file",
        executable: "claude",
      },
      "linux-arm64-musl": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.331/linux-arm64-musl/claude",
        hash: sha256("36bd0de0054eb2deff83d62b883e342a443aa3a82d030ec80dc7f9554df2a8d1"),
        archive: "file",
        executable: "claude",
      },
      "win32-x64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.331/win32-x64/claude.exe",
        hash: sha256("db6a1c2506ce797e842028fb75f38f023a712ccbf9322497652510f0a179c806"),
        archive: "file",
        executable: "claude.exe",
      },
      "win32-arm64": {
        url: "https://downloads.claude.ai/claude-code-releases/2.1.331/win32-arm64/claude.exe",
        hash: sha256("8a59cf84fa7a7c1444de97b7d2cfe4f5b36b5fca856258973d0f8321264b0c1a"),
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
    version: "2026.12.02-5c6ebdc",
    builds: {
      "darwin-arm64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-5c6ebdc/darwin/arm64/agent-cli-package.tar.gz",
        hash: sha256("6b96bc56d27652673462397e17c977db6560405646c226335e1c2a4d3694cfb9"),
        archive: "tar.gz",
        strip: 1,
        executable: "cursor-agent",
      },
      "darwin-x64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-5c6ebdc/darwin/x64/agent-cli-package.tar.gz",
        hash: sha256("0161953c2ac66f04201254b8595331c061b6cf0ed01a93ce0967213a6a419e53"),
        archive: "tar.gz",
        strip: 1,
        executable: "cursor-agent",
      },
      "linux-x64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-5c6ebdc/linux/x64/agent-cli-package.tar.gz",
        hash: sha256("1c862771d9ca8e9a41c6837f72f442d829a3883b97432100b4615ea4495ee0a0"),
        archive: "tar.gz",
        strip: 1,
        executable: "cursor-agent",
      },
      "linux-arm64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-5c6ebdc/linux/arm64/agent-cli-package.tar.gz",
        hash: sha256("5b1ec6f3b3653ff71e69e4ad835bbee44dac839ec229e6160c97687bbb38e2ff"),
        archive: "tar.gz",
        strip: 1,
        executable: "cursor-agent",
      },
      "win32-x64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-5c6ebdc/windows/x64/agent-cli-package.zip",
        hash: sha256("a64d33d130f2aef9b23174231248f90409919bf87ee82d6828bffde376ef3693"),
        archive: "zip",
        strip: 1,
        executable: "node.exe",
        launch: ["index.js"],
      },
      "win32-arm64": {
        url: "https://downloads.cursor.com/lab/2026.12.02-5c6ebdc/windows/arm64/agent-cli-package.zip",
        hash: sha256("dba2b884d396f3669932f436dc19bb649165939cdc9af095300f9e9015693ed3"),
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
    version: "1.0.98",
    builds: {
      "darwin-arm64": {
        url: "https://x.ai/cli/grok-1.0.98-macos-aarch64",
        hash: sha256("24f2280ab78d679b0cee09d3714845ca466034f8a8ec95b061f33ba12b7c3351"),
        archive: "file",
        executable: "grok",
      },
      "darwin-x64": {
        url: "https://x.ai/cli/grok-1.0.98-macos-x86_64",
        hash: sha256("ecef42ef000123b5360c348ac9ae1db72882756180f0c9fbdab1e9a55a16977d"),
        archive: "file",
        executable: "grok",
      },
      "linux-x64": {
        url: "https://x.ai/cli/grok-1.0.98-linux-x86_64",
        hash: sha256("60e9ae9afbe0f06ed154877593a31a26460b6bc61374ebab1ec1009261c5b0aa"),
        archive: "file",
        executable: "grok",
      },
      "linux-arm64": {
        url: "https://x.ai/cli/grok-1.0.98-linux-aarch64",
        hash: sha256("3b8c74a2131245730738765e2a15699f594f067e74cfd4121352062cd4915a20"),
        archive: "file",
        executable: "grok",
      },
      "win32-x64": {
        url: "https://x.ai/cli/grok-1.0.98-windows-x86_64.exe",
        hash: sha256("2255a0d1e77d4546d55c45bbe6ed5219be82e8ecf9f3f1e1213c8a6c501423b0"),
        archive: "file",
        executable: "grok.exe",
      },
      "win32-arm64": {
        url: "https://x.ai/cli/grok-1.0.98-windows-aarch64.exe",
        hash: sha256("3a8f63bb81cd7c4c8d67d994c6825e10fcda9c06aff2b4b9c40edfaec2fb2229"),
        archive: "file",
        executable: "grok.exe",
      },
    },
  },
  antigravity: {
    version: "1.5.21",
    builds: {
      "darwin-arm64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.21-6662629461196800/darwin-arm/cli_mac_arm64.tar.gz",
        hash: sha512("57774b4dfe6450f0be611f108fb5321d821291631fcee9372f4630d373426a41085b22883c4b33540f28e9b666b64a4dc21b45f42059223ec373e5ed1ef288fe"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "darwin-x64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.21-6662629461196800/darwin-x64/cli_mac_x64.tar.gz",
        hash: sha512("1127942c313690d61522fcb7f23d33b4763e04a6ec0bfae3a79a1fb00bdc529f11b82223f74b4edc57a870381ccc295258a0f352a0b3d1adb6685644b43f9e8e"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "linux-x64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.21-6662629461196800/linux-x64/cli_linux_x64.tar.gz",
        hash: sha512("bc704c0539f15dcf6f9b0661a68a2a5c18d63ef5e87061b677200e0c2f44cb93ab8920fd3db609cd54b061559620734955112fdc64900ddaa7c48ad621dc06ae"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "linux-arm64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.21-6662629461196800/linux-arm/cli_linux_arm64.tar.gz",
        hash: sha512("1a8bba2c2a1397b614be1df2101c5dad3f238a56332831ff464079ddafa1e893f6b5a68fb05a0f316e50ae4b5297acba93c1ddef230bcfe1192d23c14c49623d"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "linux-x64-musl": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.21-6662629461196800/linux-x64-musl/cli_linux_x64_musl.tar.gz",
        hash: sha512("877aa7aca73fe55e247fe3706714f6c4e67b4491502a344e71255df059b317374bb903b3480d4f82a137ba1bea3b9dd21584f076daf919d07faa4ab69e5881f6"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "linux-arm64-musl": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.21-6662629461196800/linux-arm-musl/cli_linux_arm64_musl.tar.gz",
        hash: sha512("790bdeecc30d3fe9df1bf3074ad19c7342bb45fbe0e327730785925ec7711eda79c1e8938afebe379c1e0ca9f3308fb5e39d046beec56e467c16339e16bc6858"),
        archive: "tar.gz",
        executable: "antigravity",
      },
      "win32-x64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.21-6662629461196800/windows-x64/cli_windows_x64.exe",
        hash: sha512("39731149b54eec4c838e4786edcf3461b33ab686a76485acae328b06f4fadf1c9f95b82c8f7711b7c00b14768e8b411a30ade029e432e89925fce5f1d8720e91"),
        archive: "file",
        executable: "agy.exe",
      },
      "win32-arm64": {
        url: "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.21-6662629461196800/windows-arm/cli_windows_arm64.exe",
        hash: sha512("aa3fac4a1693144ec90f98e771ed993d8781f3fd902ec97b299386d02a6212aeb9b7ad20021bbaf316c73d24959695b572fa236ef28590503cd87a2bb76d5308"),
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
