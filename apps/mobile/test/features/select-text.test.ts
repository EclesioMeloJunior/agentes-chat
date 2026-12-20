import { describe, expect, test } from "bun:test";
import { TEXT_RHYTHM } from "../../src/features/chat/logic";
import {
  quotedPassage,
  selectableText,
  selectWordsOf,
  WORDS_LIST_INDENT,
  WORDS_QUOTE_INDENT,
} from "../../src/features/chat/select-words";

/** Where `part` starts in `text`, and where it ends. */
const at = (text: string, part: string) => {
  const start = text.indexOf(part);
  return { start, end: start + part.length };
};

describe("Select text, in a sheet of its own", () => {
  test("the words as one text, their marks as runs over it", () => {
    const words = selectWordsOf("Hi **Ana**, see [the plan](https://example.com) and `npm test`.");
    expect(words.text).toBe("Hi Ana, see the plan and npm test.");
    expect(words.runs).toEqual([
      { ...at(words.text, "Ana"), bold: true },
      { ...at(words.text, "the plan"), link: true },
      { ...at(words.text, "npm test"), mono: true, plate: true, size: "code" },
    ]);
    expect(words.paragraphs).toEqual([{ start: 0, end: words.text.length, gap: 0, indent: 0, line: "body" }]);
  });

  test("each block a paragraph, the room above it a conversation's (`blockGap`)", () => {
    const words = selectWordsOf(
      "## Resumo\nFechamos três decisões:\n1. A capa\n2. O lançamento\n\nSe atrasar, avisamos.",
    );
    expect(words.text).toBe("Resumo\nFechamos três decisões:\n1.\tA capa\n2.\tO lançamento\nSe atrasar, avisamos.");
    expect(words.paragraphs.map((p) => [words.text.slice(p.start, p.end), p.gap])).toEqual([
      ["Resumo", 0],
      ["Fechamos três decisões:", TEXT_RHYTHM.underHeading],
      ["1.\tA capa", TEXT_RHYTHM.intoList],
      ["2.\tO lançamento", TEXT_RHYTHM.item],
      ["Se atrasar, avisamos.", TEXT_RHYTHM.block],
    ]);
    // A heading in the ink, a step over the words; a list's marks quiet.
    expect(words.runs[0]).toEqual({ ...at(words.text, "Resumo"), bold: true, size: "heading", tone: "ink" });
    expect(words.paragraphs[0]?.line).toBe("heading");
    expect(words.runs.filter((r) => r.tone === "faint").map((r) => words.text.slice(r.start, r.end))).toEqual([
      "1.",
      "2.",
    ]);
  });

  test("a list's items hang from their marks, their words in one column whatever the widest mark", () => {
    const items = Array.from({ length: 10 }, (_, i) => `${i + 1}. item`).join("\n");
    const words = selectWordsOf(items);
    expect(words.paragraphs).toHaveLength(10);
    for (const p of words.paragraphs) {
      expect(p).toMatchObject({ indent: WORDS_LIST_INDENT, marker: "10.", hang: true });
    }
    expect(selectWordsOf("- one\n- two").paragraphs.map((p) => p.marker)).toEqual(["•", "•"]);
  });

  test("a line break inside a block keeps its indent, with no room of its own", () => {
    const words = selectWordsOf("Before\n\n> one\n> two\n\nplain\nsoft break");
    expect(words.paragraphs.map((p) => [words.text.slice(p.start, p.end), p.gap, p.indent])).toEqual([
      ["Before", 0, 0],
      ["one", TEXT_RHYTHM.block, WORDS_QUOTE_INDENT],
      ["two", 0, WORDS_QUOTE_INDENT],
      ["plain", TEXT_RHYTHM.block, 0],
      ["soft break", 0, 0],
    ]);
    const code = selectWordsOf("```\nconst a = 1;\nconst b = 2;\n```");
    expect(code.paragraphs.map((p) => [p.gap, p.line])).toEqual([
      [0, "code"],
      [0, "code"],
    ]);
    expect(code.runs).toEqual([{ start: 0, end: code.text.length, mono: true, size: "code" }]);
  });

  test("a quote in from the edge and quieter, a table's rows on lines of their own", () => {
    const quote = selectWordsOf("> quoted line\n\nAfter");
    expect(quote.paragraphs[0]).toMatchObject({ indent: WORDS_QUOTE_INDENT, line: "body" });
    expect(quote.runs).toEqual([{ ...at(quote.text, "quoted line"), tone: "muted" }]);
    const table = selectWordsOf("| a | b |\n|---|---|\n| 1 | 2 |");
    expect(table.text).toBe("a · b\n1 · 2");
    expect(table.paragraphs.map((p) => p.gap)).toEqual([0, TEXT_RHYTHM.item]);
    expect(table.runs.filter((r) => r.bold).map((r) => table.text.slice(r.start, r.end))).toEqual(["a", "b"]);
  });

  test("a passage quoted from it reads as the field takes it", () => {
    expect(quotedPassage("1.\tA capa\n2.\tO lançamento ")).toBe("1. A capa\n2. O lançamento");
  });

  test("a build without the text view shows the words as plain text: blocks apart, list marks kept", () => {
    expect(selectableText("Hi **Ana**, see [the plan](https://example.com).\n\n- one\n- two")).toBe(
      "Hi Ana, see the plan.\n\n• one\n• two",
    );
    expect(selectableText("1. first\n2. second")).toBe("1. first\n2. second");
    expect(selectableText("## Title\nWords under it")).toBe("Title\n\nWords under it");
    expect(selectableText("```\nconst a = 1;\n```")).toBe("const a = 1;");
    expect(selectableText("   ")).toBe("");
  });
});
