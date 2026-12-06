import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { talkFolds, talkSides } from "@agenteschat/client/lib/talk-line";

const src = (path: string) => readFileSync(join(import.meta.dir, "../../src/features", path), "utf8");

test("every kind of agents talking draws the one talk line, as the web's", () => {
  for (const file of ["chat/ConsultGroup.tsx", "chat/WorkLine.tsx", "chat/ReachLines.tsx"])
    expect([file, src(file).includes("AgentTalkLine")]).toEqual([file, true]);
  // No quote of another agent's answer, no hairlines, no verb: the kit's arrows icon between the names.
  expect(() => src("chat/RelayQuote.tsx")).toThrow();
  const line = src("chat/AgentTalkLine.tsx");
  expect(line).toContain('<LineIcon variant="footnote" name="swap"');
  expect(line).not.toContain("agentTalk.asked");
  expect(line).toContain('accessibilityLabel={[talking, word].filter(Boolean).join(", ")}');
  expect(line).not.toContain("hairlineWidth");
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
  expect([...folded]).toEqual(["b"]);
  expect(talkSides(groups.get("a") ?? [])).toEqual({ askers: ["theo", "iris"], asked: ["atlas"] });
  expect(src("chat/screen/useChatRows.ts")).toContain("talkFolds(");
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
