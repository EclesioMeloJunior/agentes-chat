/**
 * Our icons for an agent's line (ADR 0084, addendum of 2026-12-13): every name is in both apps' icon sets
 * (`packages/ui` and `apps/mobile/src/ui`), so a line never leads with an emoji. The agent's own `set_status` picks one
 * of these by name (`packages/engine/src/agent-status.ts`); the apps draw them (`packages/client/src/lib/presence.ts`).
 * Each must read at 14px beside words: a branch alone (`pullRequest`) read as a chair, so a pull request is `gitPull`,
 * and a channel is `comment` (a speech bubble), not `message` (a box at that size).
 */
export const AGENT_STATUS_ICONS = [
  "issue",
  "replay",
  "flag",
  "comment",
  "globe",
  "code",
  "drive",
  "book",
  "checks",
  "chart",
  "mail",
  "plug",
  "computerLinux",
  "clock",
  "info",
  "bolt",
  "pause",
  "search",
  "pen",
  "bulb",
  "calendar",
  "gitPull",
  "spreadsheet",
  "slides",
  "image",
  "phone",
  "key",
  "shield",
  "star",
  "sparkle",
] as const;
export type AgentStatusIcon = (typeof AGENT_STATUS_ICONS)[number];
