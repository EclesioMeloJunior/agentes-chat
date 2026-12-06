import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { leadingMention, reminderOf, reminderWords } from "@agenteschat/client/lib/routines";
import { routineTileSize } from "../../src/features/chat/routine-head";
import { variantMetrics } from "../../src/ui/type-scale";

const src = (file: string) => readFileSync(join(import.meta.dir, "../../src", file), "utf8");
const line = (os: "ios" | "android", variant: "cardTitle", k = 1) => {
  const { fontSize = 0, lineHeight = 0 } = variantMetrics(os, variant);
  return { fontSize: fontSize * k, lineHeight: lineHeight * k };
};

describe("a routine's message opens with its head", () => {
  test("the tile is as tall as the name's line, beside it alone", () => {
    // iOS: the name 15/20; Android: title small 14/20.
    expect(routineTileSize(line("ios", "cardTitle"))).toBe(20);
    expect(routineTileSize(line("android", "cardTitle"))).toBe(20);
    // It grows with the text size, as the line does.
    expect(routineTileSize(line("ios", "cardTitle", 1.3))).toBe(26);
  });

  test("its name and its kind are one line each, no chevron, a hairline over the words", () => {
    const head = src("features/chat/RoutineHead.tsx");
    expect(head.match(/numberOfLines=\{1\}/g)?.length).toBe(3);
    expect(head).toContain('<IconTile icon={routine ? "clock" : "bell"} size={tile} />');
    expect(head).toContain('head: { flexDirection: "row", alignItems: "flex-start", gap: 8 },');
    expect(head).not.toContain("chevron");
    expect(head).toContain("line: { height: StyleSheet.hairlineWidth, marginVertical: 12 },");
    // "Ver relatório" unfolds the report by touch, and as an action of the whole head for a screen reader.
    expect(head).toContain('accessibilityActions={report ? [{ name: "report", label: reportWord }] : undefined}');
    // What it is, in the words the web's head says too.
    expect(head).toContain('t("channel.routineKind")');
  });

  test("wherever its words stand in a column; compact's one line and a card alone keep the tag", () => {
    const row = src("features/chat/MessageRow.tsx");
    expect(row).toContain("const headed = Boolean(routine || reminding) && !compact && Boolean(inBubble || words);");
    expect(row).toContain("{routine && !headed ? (");
    expect(row).toContain("{routine && report && !headed ? (");
    // In a bubble under its name line (a channel's), else first; in the other looks under the name line.
    expect(row).toContain("<View style={styles.headUnderName}>{routineHead}</View>");
    expect(row).toMatch(/\{nameLine && !askAlone \? who\(false\) : null\}\s+\{routineHead\}/);
    // A head of its own is no tag: a DM's bubble with nothing else to say opens with no name line.
    expect(row).toContain("((reminder || routine) && !headed)");
  });
});

describe("a reminder's message opens with the same head", () => {
  test("its kind and whom it is for, the bell's tile, a tap opens it in Routines", () => {
    const head = src("features/chat/RoutineHead.tsx");
    // Its routine is named with its own words: the head says what it is and whom it is for instead.
    expect(head).toContain('const title = routine ? of.name : t("channel.reminder");');
    expect(head).toContain('t("channel.reminderFor", { name: of.forName })');
    expect(head).toContain('t("channel.reminderForYou")');
    expect(head).toContain('t(routine ? "channel.routineTagTip" : "channel.reminderTip")');
    // With no routine to open, nothing to press.
    expect(head).toContain("disabled={!onOpen}");
    const row = src("features/chat/MessageRow.tsx");
    expect(row).toContain('{reminder && !headed ? <Tag icon="bell" label={t("channel.reminder")} /> : null}');
    expect(row).toContain(
      'forName: remindsMe ? null : reminds || leadingMention(rowBody) || t("channel.unknownPerson"),',
    );
    expect(row).toContain("const headRoutine = routine?.id ?? reminding?.routineId ?? null;");
  });

  test("its words lose the mentions they open with, but on compact's one line, where it keeps its tag", () => {
    expect(reminderWords("@ana Sexta: vence o boleto do aluguel")).toBe("Sexta: vence o boleto do aluguel");
    expect(reminderWords("@ana @bruno.lima Revisar a página de preços")).toBe("Revisar a página de preços");
    // A mention inside the words stays; words that are only a mention stay whole.
    expect(reminderWords("Pedir para @ana revisar")).toBe("Pedir para @ana revisar");
    expect(reminderWords("@ana")).toBe("@ana");
    const row = src("features/chat/MessageRow.tsx");
    expect(row).toContain(
      'const body = reminding && look.style !== "compact" && rowBody ? reminderWords(rowBody) : rowBody;',
    );
  });

  test("the routine it comes from and whom it reminds, from the message", () => {
    const meta = {
      reminder: true,
      reminderFor: "u-1",
      routineId: "r-1",
      routine: { id: "r-1", name: "Sexta: vence o boleto", runId: "rr-1" },
    };
    expect(reminderOf(meta)).toEqual({ routineId: "r-1", forUserId: "u-1" });
    expect(reminderOf({ reminder: true, routineId: "r-2" })).toEqual({ routineId: "r-2", forUserId: null });
    expect(reminderOf({ reminder: true })).toEqual({ routineId: null, forUserId: null });
    // Someone the workspace no longer lists is named by the handle the words opened with.
    expect(leadingMention("@bruno.lima Revisar")).toBe("@bruno.lima");
    expect(leadingMention("Revisar")).toBeNull();
  });
});
