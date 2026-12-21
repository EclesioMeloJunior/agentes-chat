import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type TalkNotice, talkFolds, talkNoticeOf, talkSides } from "@agenteschat/client/lib/talk-line";
import { talkMentionHref } from "../../src/features/chat/logic";

const src = (path: string) => readFileSync(join(import.meta.dir, "../../src/features", path), "utf8");

test("every kind of agents talking draws the one talk card", () => {
  for (const file of ["chat/ConsultGroup.tsx", "chat/WorkLine.tsx", "chat/ReachLines.tsx"])
    expect([file, src(file).includes("<AgentTalkCard")]).toEqual([file, true]);
  expect(() => src("chat/AgentTalkLine.tsx")).toThrow();
  expect(() => src("chat/RelayQuote.tsx")).toThrow();
  const card = src("chat/AgentTalkCard.tsx");
  // Each face right before its own name, the one at work in its aura; the names wrap between one another.
  expect(card).toContain("talkSideParts(i18n.language, ids");
  expect(card).toContain('mode={live ? "think" : "idle"}');
  expect(card).toContain(
    'names: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 4 },',
  );
  // The question quiet in two lines at most; under it only the state while it says something: no answer, clock or
  // "View" (the whole card is the tap).
  expect(card).toContain('<Text variant="small" tone="muted" numberOfLines={2} style={styles.question}>');
  expect(card).not.toMatch(/TalkCardRow|talkCard\.see|stillAnswering/);
  // A bubble on the agents' column in bubbles, the message card elsewhere; no bar at its side.
  expect(card).toContain("<BubblePartContext.Provider value={part}>");
  expect(card).toContain("plateInset(look, quiet)");
  expect(card).not.toContain("borderLeft");
  // The whole card is the tap, the names, the question and the state in one label.
  expect(card).toContain('accessibilityLabel={[talking, question, foot?.text].filter(Boolean).join(". ")}');
});

test("rows of one agent asked by others in a row fold the same way the web folds them", () => {
  const handOff = (asker: string, id: string) => ({
    notice: {
      kind: "hand_off",
      text: "x",
      refs: { consultationId: id, askerAgentId: asker, agentId: "atlas", question: "q", status: "open" },
    },
  });
  const { groups, folded } = talkFolds([
    { id: "a", meta: handOff("theo", "c1") },
    { id: "b", meta: handOff("iris", "c2") },
  ]);
  // The line is in the newest row's place.
  expect([...folded]).toEqual(["a"]);
  expect(talkSides(groups.get("b") ?? [])).toEqual({ askers: ["theo", "iris"], asked: ["atlas"] });
  expect(src("chat/screen/useChatRows.ts")).toContain("talkFolds(");
});

test("another agent's @mention in a channel draws the talk card in the DM; a tap opens it where it was written", () => {
  const mention = (refs: Record<string, string>) =>
    talkNoticeOf({
      notice: {
        kind: "hand_off",
        text: "x",
        refs: { askerAgentId: "theo", agentId: "atlas", question: "q", mention: "m1", mentionIn: "general", ...refs },
      },
    }) as TalkNotice;
  expect(talkMentionHref(mention({ mentionThread: "root" }))).toBe("/chat/general?thread=root&m=m1");
  expect(talkMentionHref(mention({}))).toBe("/chat/general?m=m1");
  const handOff = talkNoticeOf({
    notice: { kind: "hand_off", text: "x", refs: { consultationId: "c1", askerAgentId: "theo", agentId: "atlas" } },
  }) as TalkNotice;
  expect(talkMentionHref(handOff)).toBeNull();
});

test("a voice note's player takes the column, up to the cards' width", () => {
  expect(src("voice/VoiceMessage.tsx")).toContain('box: { gap: 6, width: "100%", maxWidth: VOICE_MAX_W },');
  expect(src("chat/MessageRow.tsx")).toContain("voiced && styles.voicedBubble");
});

test("the style picker: names wrap whole, two rows of two on a narrow phone", () => {
  const page = src("me/ChatLookPage.tsx");
  expect(page).toContain("const twoRows = useWindowDimensions().width < STYLES_TWO_ROWS_BELOW;");
  const picker = page.slice(page.indexOf("function StylePicker("), page.indexOf("function StylePicker(") + 2400);
  expect(picker).not.toContain("numberOfLines");
});
