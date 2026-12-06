import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { teamWeekCardOf, teamWeekGroups } from "@agenteschat/client/lib/team-week";
import {
  PREVIEW_CARD,
  PREVIEW_LODI,
  PREVIEW_MESSAGE,
  PREVIEW_ORG,
  PREVIEW_PROPOSALS,
} from "../../src/features/preview/team-week-states";

const app = (path: string) => readFileSync(join(import.meta.dir, "../../app", path), "utf8");

describe("the team week card's preview (preview/kit/team-week)", () => {
  test("three of the right hand's fixes, each under its agent's face: two left out, one applied", () => {
    const card = teamWeekCardOf(PREVIEW_MESSAGE.meta);
    expect(card?.rows.map((r) => r.kind)).toEqual(["channel", "budget", "model"]);
    expect(teamWeekGroups(card?.rows ?? []).map((g) => g.rows.length)).toEqual([1, 1, 1]);
    expect(PREVIEW_CARD.proposalIds).toEqual(PREVIEW_PROPOSALS.map((p) => p.id));
    expect(PREVIEW_PROPOSALS.map((p) => [p.status, p.reviewed, p.decidedByAgent?.agentId])).toEqual([
      ["refused", true, PREVIEW_LODI],
      ["refused", true, PREVIEW_LODI],
      ["accepted", true, PREVIEW_LODI],
    ]);
    // Left out, whoever may make it applies it anyway; applied, they may put it back.
    expect(PREVIEW_PROPOSALS.map((p) => [p.applicable, p.undoable])).toEqual([
      [true, false],
      [true, false],
      [false, true],
    ]);
  });

  test("one line from before the review wrote for people, one long line in Portuguese, one short", () => {
    const [old, long, short] = PREVIEW_PROPOSALS as ((typeof PREVIEW_PROPOSALS)[number] & { reviewLocale?: string })[];
    // Written in English for the agent, naming the setting by its id, with no language of its own.
    expect(old?.review).toContain("channel_add");
    expect(old?.reviewLocale).toBeUndefined();
    // Long enough for more than three lines in the card's column.
    expect(long?.reviewLocale).toBe("pt-BR");
    expect(long?.review?.length ?? 0).toBeGreaterThan(140);
    expect(short?.reviewLocale).toBe("pt-BR");
  });

  test("drawn by the conversation's own row on a DM's look, on a cache of its own, an owner's workspace", () => {
    const screen = app("preview/kit/team-week.tsx");
    expect(screen).toContain("<MessageRow message={PREVIEW_MESSAGE} grouped={false} meId={PREVIEW_ME} readOnly />");
    expect(screen).toContain("const look = useConversationLook(true, agentLook(lodi).color, PREVIEW_DM);");
    for (const piece of [
      "<PreviewOrg org={PREVIEW_ORG}>",
      "<QueryClientProvider client={cache}>",
      "<ApiProvider client={api}>",
      "<WorkspaceRowData>",
      "<ConversationRowData channelId={PREVIEW_DM}>",
      "<AskStoreProvider store={asks}>",
      "<RowLookContext.Provider value={look}>",
      "cache.setQueryData(keys.cardProposals(orgId, PREVIEW_CARD.proposalIds), PREVIEW_PROPOSALS);",
    ])
      expect({ piece, there: screen.includes(piece) }).toEqual({ piece, there: true });
    expect(PREVIEW_ORG.permissions).toContain("administrator");
    // The message is the week's line in the reader's language, the card under it.
    expect(PREVIEW_MESSAGE.meta?.bodyCode).toBe("team_week");
    // It walks the card's top, then its end.
    expect(screen).toContain('{ name: "team-week-top", ms: STEP_MS }');
    expect(screen).toContain("scroll.current?.scrollToEnd({ animated: false })");
    expect(screen).toContain('{ name: "done", ms: 0 }');
    // Only in measuring builds: the kit's stack leaves for the app's start in any other.
    const kit = app("preview/kit/_layout.tsx");
    expect(kit).toContain('<Stack.Screen name="team-week" options={page} />');
    expect(kit).toContain('return PERF_BENCH ? <KitStack /> : <LandOn href="/" />;');
  });
});
