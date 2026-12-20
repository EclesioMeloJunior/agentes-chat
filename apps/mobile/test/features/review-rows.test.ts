import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Proposal } from "@agenteschat/client";
import { proposalOutcome } from "../../src/features/agents/logic";
import { PREVIEW_PROPOSALS } from "../../src/features/preview/team-week-states";
import { translator } from "./fixtures";

/**
 * A change the agents' review weighed, as a row of the week's card and of a card of several changes says it (ADR 0219):
 * how it ended, the review's why in at most three lines, then its action ("Make the change", Undo) under the words, at
 * their start. Beside them, the action took half the row and wrapped a long why every two or three words.
 */

const src = (f: string) => readFileSync(join(import.meta.dir, "../../src/features", f), "utf8");
const between = (text: string, from: string, to: string) => text.slice(text.indexOf(from), text.indexOf(to));

describe("a reviewed change's row", () => {
  test("the week's card: the action in the words' column, after the why, never at the row's side", () => {
    const card = src("right-hand/TeamWeekCard.tsx");
    const fix = between(card, "function FixRow(", "function Tick(");
    const words = fix.slice(fix.indexOf("<View style={styles.words}>"));
    expect(words).toContain("<ReviewWhy why={why ?? null} />");
    const why = words.indexOf("<ReviewWhy");
    expect(words.indexOf("<UndoProposal id={proposal.id} row />")).toBeGreaterThan(why);
    expect(words.indexOf("<ApplyProposal id={proposal.id} row />")).toBeGreaterThan(why);
    // Nothing beside the words: the row is the words' alone.
    expect(fix).not.toContain("styles.side");
  });

  test("a card of several changes: each row's action under its words too", () => {
    const card = src("agents/InstructionProposalCard.tsx");
    const rows = between(card, "const rowList = (list: Proposal[]) => (", "const groups = proposalSections(rows);");
    const fill = rows.slice(rows.indexOf("<View style={styles.fill}>"));
    expect(fill).toContain("<ReviewWhy why={outcome.why} />");
    expect(fill).toContain(
      "{p.undoable ? <UndoProposal id={p.id} row /> : p.applicable ? <ApplyProposal id={p.id} row /> : null}",
    );
    expect(fill.indexOf("<UndoProposal")).toBeGreaterThan(fill.indexOf("<ReviewWhy"));
  });

  test("`row` puts the action under the words, its word's ink on their edge; the why stops at three lines", () => {
    const card = src("agents/InstructionProposalCard.tsx");
    for (const fn of ["export function UndoProposal(", "export function ApplyProposal("]) {
      const body = card.slice(card.indexOf(fn), card.indexOf("\n}\n", card.indexOf(fn)));
      expect(body).toContain("return row ? (\n    <View style={styles.under}>\n      <RowAction strong");
    }
    expect(card).toContain('under: { alignSelf: "flex-start", marginLeft: -4 },');
    expect(card).toContain("export const WHY_LINES = 3;");
    expect(card).toContain('<Text variant="footnote" tone="faint" numberOfLines={WHY_LINES}>');
  });
});

describe("the review's why on the phone", () => {
  const ended = (patch: Partial<Proposal>): Proposal =>
    ({
      status: "refused",
      stale: false,
      decidedBy: null,
      decidedByAgent: { agentId: "lodi", name: "Lodi" },
      reviewed: true,
      undoneBy: null,
      undoneAt: null,
      decidedAt: "2026-12-01T12:00:00.000Z",
      target: { type: "agent_settings", agentId: "theo" },
      review: null,
      ...patch,
    }) as Proposal;

  test("a line from before, in English and naming the setting by its id: only how it ended", async () => {
    const pt = await translator("pt-BR");
    const [old] = PREVIEW_PROPOSALS;
    if (!old) throw new Error("no stand-in");
    const outcome = proposalOutcome(pt, old, "me");
    expect(outcome.words).toBe("Não aplicado pelo Lodi");
    expect(outcome.why).toBeNull();
    // The same with a language of its own but the setting's id in it: never shown.
    expect(proposalOutcome(pt, { ...old, reviewLocale: "pt-BR" }, "me").why).toBeNull();
  });

  test("a line written for people shows as it is; the server's own from before, in the reader's language", async () => {
    const pt = await translator("pt-BR");
    const why = "A Ada parou no limite só uma vez nesta semana.";
    expect(proposalOutcome(pt, ended({ review: why, reviewLocale: "pt-BR" }), "me").why).toBe(why);
    expect(proposalOutcome(pt, ended({ review: "Nobody in the workspace may make this change." }), "me").why).toBe(
      "Ninguém no workspace pode fazer essa mudança.",
    );
  });
});
