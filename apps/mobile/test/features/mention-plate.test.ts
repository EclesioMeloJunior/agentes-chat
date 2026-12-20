import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHAT_RHYTHM } from "@agenteschat/client/lib/chat-look";
import { MENTION_INSET, MSG_INSET, mentionPlateFrame } from "../../src/features/chat/logic";

const src = (file: string) => readFileSync(join(import.meta.dir, "../../src", file), "utf8");

describe("a mention of me outside a bubble sits on a plate", () => {
  test("off the screen's edges, half a turn over and under the words, which stay where they were", () => {
    const { block, turn } = CHAT_RHYTHM.comfortable;
    // Comfortable: the row reaches 4 past its words; the plate 6 more, so 10 over the name and under the words.
    expect(mentionPlateFrame(block, turn, false)).toEqual({ left: 6, right: 6, top: -6, bottom: -6 });
    expect(block - mentionPlateFrame(block, turn, false).top).toBe(turn / 2);
    // The face stands 8 in from the plate's edge.
    expect(MSG_INSET - MENTION_INSET).toBe(8);
    // Compact's turns are 8 apart: 4 over and under.
    const compact = CHAT_RHYTHM.compact;
    expect(mentionPlateFrame(compact.block, compact.turn, false).top).toBe(compact.block - compact.turn / 2);
    // On the quote it answers, it starts at the row's top, never over the quote.
    expect(mentionPlateFrame(block, turn, true).top).toBe(0);
  });

  test("grouped, or over a grouped row, it reaches half a part gap, never into its neighbour", () => {
    const { block, part } = CHAT_RHYTHM.comfortable;
    expect(block - mentionPlateFrame(block, part, false).top).toBe(part / 2);
    expect(block - mentionPlateFrame(block, part, false).bottom).toBe(part / 2);
    const row = src("features/chat/MessageRow.tsx");
    expect(row).toContain(
      'const plateGap = rowGap < rhythm.turn || runAt === "start" || runAt === "mid" ? rhythm.part : rhythm.turn;',
    );
  });

  test("the row draws the plate behind its parts, not as its own background", () => {
    const row = src("features/chat/MessageRow.tsx");
    expect(row).toContain("{tintsMe && !inBubble ? (");
    // Never on a reminder: its head ("For you") or its tag says whom it is for.
    expect(row).toContain("const tintsMe = mentionsMe && !reminder;");
    expect(row).toContain("mentionPlateFrame(rhythm.block, plateGap, quoteAbove || liveRef !== null),");
    expect(row).toContain('mentionPlate: { position: "absolute", borderRadius: 14 },');
    expect(row).not.toContain("tintsMe && !inBubble && { backgroundColor:");
  });
});
