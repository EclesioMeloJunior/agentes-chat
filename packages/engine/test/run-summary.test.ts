import { afterEach, describe, expect, test } from "bun:test";
import { asc, eq, schema } from "@agenteschat/db";
import type { ModelMessage, ModelRequest } from "@agenteschat/providers";
import type { FakeReply } from "@agenteschat/providers/testing";
import { createJobHandlers, drainOutbox, noteConfidentialRun, postPersonMessage, type ToolSource } from "../src";
import { RUN_SUMMARY_HEADING, SUMMARY_KEEP_STEPS, shiftAfterSummary, summarizeOlderSteps } from "../src/context-budget";
import { type Fixture, setup } from "./fixtures";

const SAID = "[New message from Ana, while you were working]: skip r3, it is a draft";
const SERVER_NOTE = "[You have 2 turns left: wrap up.]";

/**
 * History, the trigger's turn (index 1), then one call and its result per step; `said` and a server note land after
 * step 1, and step 2 sends an email.
 */
function run(steps: number, said?: string): ModelMessage[] {
  const messages: ModelMessage[] = [
    { role: "user", content: "[Ana]: earlier chat" },
    { role: "user", content: [{ type: "text", text: "[Ana]: (current message) read every report" }] },
  ];
  for (let i = 0; i < steps; i++) {
    messages.push({
      role: "assistant",
      content: [
        { type: "text", text: `Reading r${i}.` },
        i === 2
          ? { type: "tool_use", id: `t${i}`, name: "send_email", input: { to: "ana@example.com" } }
          : { type: "tool_use", id: `t${i}`, name: "read_report", input: { name: `r${i}` } },
      ],
    });
    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          toolUseId: `t${i}`,
          content: i === 2 ? "sent, id m_1\nqueued for delivery" : `report r${i}: total ${i * 100}`,
        },
        ...(i === 1 && said
          ? [
              { type: "text" as const, text: said },
              { type: "text" as const, text: SERVER_NOTE },
            ]
          : []),
      ],
    });
  }
  return messages;
}

describe("summarizeOlderSteps", () => {
  test("the older steps become one block on the trigger's turn; the last steps, the history and the trigger stay", async () => {
    const asked: string[] = [];
    const messages = run(10, SAID);
    const out = await summarizeOlderSteps(
      async (_system, prompt) => {
        asked.push(prompt);
        return "## What I found\n- r0 total 0, r1 total 100";
      },
      { messages, notesAt: 1, task: "read every report", note: "next: r9", summaryWindowTokens: 200_000 },
    );
    expect(out).not.toBeNull();
    const kept = out?.messages ?? [];
    expect(kept[0]).toEqual(messages[0] as ModelMessage);
    // Two of the history, then the last steps whole, each call with its result.
    expect(kept).toHaveLength(2 + SUMMARY_KEEP_STEPS * 2);
    expect(kept.slice(2)).toEqual(messages.slice(-SUMMARY_KEEP_STEPS * 2));
    const trigger = kept[1]?.content as { type: string; text: string }[];
    expect(trigger[0]?.text).toContain("(current message) read every report");
    const block = trigger.at(-1)?.text ?? "";
    expect(block.startsWith(RUN_SUMMARY_HEADING)).toBe(true);
    expect(block).toContain("r0 total 0, r1 total 100");
    // What a person said meanwhile, the calls with an effect and the progress note are kept word for word, not left
    // to the summary; the server's own notes and the reads are not.
    expect(block).toContain(`- ${SAID}`);
    expect(block).not.toContain(SERVER_NOTE);
    expect(block).toContain(
      '## Calls with an effect in those steps (word for word)\n- send_email {"to":"ana@example.com"} → sent, id m_1\n\n',
    );
    expect(block).not.toContain("- read_report");
    expect(block).toContain("## My progress note\nnext: r9");
    expect(asked[0]).toContain("Result of read_report: report r3: total 300");
    expect(asked[0]).not.toContain("report r4:");

    // A second summary folds the first in and carries its messages; still one block.
    const longer = [...kept];
    for (let i = 10; i < 14; i++)
      longer.push(
        { role: "assistant", content: [{ type: "tool_use", id: `t${i}`, name: "read_report", input: {} }] },
        { role: "user", content: [{ type: "tool_result", toolUseId: `t${i}`, content: `report r${i}` }] },
      );
    const again = await summarizeOlderSteps(
      async (_system, prompt) => {
        asked.push(prompt);
        return "## What I found\n- r0 to r7 read";
      },
      { messages: longer, notesAt: 1, task: "read every report", summaryWindowTokens: 200_000 },
    );
    expect(asked[1]).toContain("<previous_summary>");
    const blocks = ((again?.messages[1]?.content ?? []) as { type: string; text: string }[]).filter((b) =>
      b.text.startsWith(RUN_SUMMARY_HEADING),
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.text).toContain(`- ${SAID}`);
    expect(blocks[0]?.text).toContain('- send_email {"to":"ana@example.com"} → sent, id m_1');
    expect(blocks[0]?.text).toContain("r0 to r7 read");
  });

  test("too few older steps, or no trigger index: nothing to summarize; an empty summary is a failure", async () => {
    const never = async () => {
      throw new Error("not called");
    };
    const input = { task: "t", summaryWindowTokens: 200_000 };
    expect(
      await summarizeOlderSteps(never, { ...input, messages: run(SUMMARY_KEEP_STEPS + 1), notesAt: 1 }),
    ).toBeNull();
    expect(await summarizeOlderSteps(never, { ...input, messages: run(12), notesAt: undefined })).toBeNull();
    await expect(summarizeOlderSteps(async () => " ", { ...input, messages: run(12), notesAt: 1 })).rejects.toThrow();
  });

  test("indexes into the messages move with them; one inside the summarized steps lands on the trigger's turn", () => {
    // Messages 2..9 became the summary on message 1.
    const t = { postedUpTo: 12, saidNow: [{ at: 1 }, { at: 5 }, { at: 10 }, {}] };
    shiftAfterSummary(t, 2, 10);
    expect(t).toEqual({ postedUpTo: 4, saidNow: [{ at: 1 }, { at: 1 }, { at: 2 }, {}] });
    const inside = { postedUpTo: 6 };
    shiftAfterSummary(inside, 2, 10);
    expect(inside.postedUpTo).toBe(2);
  });
});

describe("in a run", () => {
  let f: Fixture;
  afterEach(async () => {
    confidential = false;
    const current = f;
    f = undefined as unknown as Fixture;
    await current?.close();
  });

  /** Its tool's results mark the run as one of a confidential thread (ADR 0190). */
  let confidential = false;
  const reader: ToolSource = {
    name: "reader",
    tools: async () => [
      {
        name: "read_report",
        description: "Read a report",
        scope: "",
        inputSchema: { type: "object", properties: { name: { type: "string" } }, additionalProperties: false },
        async execute(input, ctx) {
          if (confidential) noteConfidentialRun(ctx.runId);
          return { content: `${input.name}:${"x".repeat(6000)}` };
        },
      },
    ],
  };
  const isSummary = (req: ModelRequest) => JSON.stringify(req.system).includes("You compress the earlier steps");
  const STEPS = 16;
  /** ~13k tokens of prompt and tools, ~2k per result: the window fills around the ninth result. */
  const WINDOW = 40_000;

  async function go(summary: (req: ModelRequest) => FakeReply) {
    let calls = 0;
    f = await setup({
      toolSources: [reader],
      reply: (req: ModelRequest) => {
        if (isSummary(req)) return summary(req);
        calls++;
        return calls <= STEPS
          ? { chunks: [`Reading r${calls}.`], toolUses: [{ name: "read_report", input: { name: `r${calls}` } }] }
          : { chunks: ["All read."] };
      },
    });
    const handlers = createJobHandlers({ ...f.jobDeps, contextWindowTokens: WINDOW, maxOutputTokens: 1000 });
    await postPersonMessage({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, f.general.id, {
      body: "@dev read every report",
    });
    await drainOutbox(f.db, handlers);
    const [row] = await f.db.select().from(schema.agentRuns);
    const steps = await f.db
      .select()
      .from(schema.agentRunSteps)
      .where(eq(schema.agentRunSteps.runId, row?.id ?? ""))
      .orderBy(asc(schema.agentRunSteps.seq));
    const budget = steps.flatMap((s) =>
      "contextBudget" in s.data ? [s.data.contextBudget as Record<string, unknown>] : [],
    );
    const summaryCalls = f.provider.calls.filter((c) => isSummary(c.request)).length;
    return { row, budget, summaryCalls };
  }

  test("past the placeholders, the older steps become a summary through the gateway, recorded for the agent", async () => {
    const { row, budget } = await go(() => ({ chunks: ["## What I found\n- r1 to r9 read, all fine"] }));
    expect(row?.status).toBe("done");
    const summarized = budget.find((b) => b.summary && "messages" in (b.summary as object));
    expect(summarized).toBeDefined();
    const stored = (row?.transcript as unknown as { messages: ModelMessage[] } | undefined)?.messages;
    expect(JSON.stringify(stored)).toContain("r1 to r9 read, all fine");
    const usage = await f.db.select().from(schema.usageRecords).where(eq(schema.usageRecords.kind, "summary"));
    expect(usage.length).toBeGreaterThan(0);
    expect(usage[0]).toMatchObject({ orgId: f.org.id, agentId: row?.agentId, runId: row?.id });
    // The next call reads the summary, and the latest results whole.
    const sent = f.provider.calls.filter((c) => !isSummary(c.request)).at(-1)?.request.messages ?? [];
    expect(JSON.stringify(sent)).toContain(RUN_SUMMARY_HEADING);
  });

  test("the summary call failing: the placeholders alone, not asked again, and the run still ends well", async () => {
    const { row, budget, summaryCalls } = await go(() => ({
      chunks: [],
      failMidStream: { error: "overloaded", retryable: false, inputTokens: null },
    }));
    expect(row?.status).toBe("done");
    expect(budget.some((b) => b.summary && "error" in (b.summary as object))).toBe(true);
    expect(budget.filter((b) => b.summary)).toHaveLength(1);
    expect(summaryCalls).toBe(1);
    const stored = (row?.transcript as unknown as { messages: ModelMessage[] } | undefined)?.messages;
    expect(JSON.stringify(stored)).not.toContain(RUN_SUMMARY_HEADING);
  });

  test("a summary cut at its token cap is a failure: the placeholders alone", async () => {
    const { row, budget } = await go(() => ({ chunks: ["## Goal\n- read"], stopReason: "max_tokens" }));
    expect(row?.status).toBe("done");
    expect(budget.find((b) => b.summary)?.summary).toEqual({ error: "summary cut at its token cap" });
    const stored = (row?.transcript as unknown as { messages: ModelMessage[] } | undefined)?.messages;
    expect(JSON.stringify(stored)).not.toContain(RUN_SUMMARY_HEADING);
  });

  test("a confidential thread's run: no summary, its words go to no other model", async () => {
    confidential = true;
    const { row, budget, summaryCalls } = await go(() => ({ chunks: ["## Goal\n- read"] }));
    expect(row?.status).toBe("done");
    expect(budget.length).toBeGreaterThan(0);
    expect(budget.some((b) => b.summary)).toBe(false);
    expect(summaryCalls).toBe(0);
  });
});
