import { afterEach, describe, expect, test } from "bun:test";
import { and, eq, schema } from "@agenteschat/db";
import {
  consolidateItem,
  consolidateOrg,
  drainOutbox,
  editContextItem,
  insertContextItem,
  insertMessage,
  makeTeamMemory,
  type NewContextItem,
  postPersonMessage,
  retrieveForRun,
  type ToolContext,
} from "../src";
import { type Fixture, setup } from "./fixtures";

let f: Fixture;
afterEach(() => f?.close());

const ISSUE = "https://github.example.com/acme/api/issues/12";

/** @dev's run in #general answering the owner's `body`. */
async function runOn(body: string): Promise<ToolContext> {
  const trigger = await insertMessage(f.db, {
    orgId: f.org.id,
    channelId: f.general.id,
    author: { type: "person", userId: f.owner.id },
    body,
  });
  const [run] = await f.db
    .insert(schema.agentRuns)
    .values({
      orgId: f.org.id,
      agentId: f.agent.id,
      channelId: f.general.id,
      threadRootId: trigger.id,
      triggerMessageId: trigger.id,
      trigger: "mention",
      hop: 1,
    })
    .returning();
  if (!run) throw new Error("no run");
  return {
    db: f.db,
    orgId: f.org.id,
    agentId: f.agent.id,
    runId: run.id,
    channelId: f.general.id,
    threadRootId: trigger.id,
    triggerMessageId: trigger.id,
  };
}

async function call(ctx: ToolContext, name: string, input: Record<string, unknown>) {
  if (!f.tools) throw new Error("no tools");
  const res = await f.tools.invoke(ctx, { toolUseId: `tu_${crypto.randomUUID()}`, name, input });
  if (res.type !== "result") throw new Error(`${name}: ${res.type}`);
  return res.output as { content: string; isError?: boolean };
}

const active = () =>
  f.db
    .select()
    .from(schema.contextItems)
    .where(and(eq(schema.contextItems.orgId, f.org.id), eq(schema.contextItems.status, "active")));

const agentFact = (content: string, link?: string): NewContextItem => ({
  orgId: f.org.id,
  kind: "fact",
  scopeType: "agent",
  scopeId: f.agent.id,
  agentId: f.agent.id,
  content,
  link,
  createdByKind: "agent",
  createdById: f.agent.id,
});

describe("link, don't copy: a memory keeps the fact and where the rest lives", () => {
  test("remember keeps the link; search, expand and update_memory carry it; a secret in it is refused", async () => {
    let step = 0;
    let id = "";
    f = await setup({
      contextTools: true,
      reply: (req) => {
        step++;
        const saved = /as ([0-9a-f-]{36})/.exec(JSON.stringify(req.messages.at(-1)?.content));
        if (saved?.[1]) id = saved[1];
        const calls: Record<number, { name: string; input: Record<string, unknown> }> = {
          1: {
            name: "remember",
            input: { content: "The billing export bug is tracked in issue 12", key: "billing export bug", link: ISSUE },
          },
          2: { name: "search_context", input: { query: "billing export bug" } },
          3: { name: "expand", input: { item_id: id } },
          4: { name: "update_memory", input: { item_id: id, content: "The billing export bug (issue 12) is fixed" } },
          5: {
            name: "remember",
            input: {
              content: "The report lives in the shared doc",
              link: "https://docs.example.com/d?token=sk-ant-api03-zzzzzzzzzzzzzzzzzzzzzz",
            },
          },
        };
        const call = calls[step];
        return call ? { chunks: [], toolUses: [call] } : { chunks: ["done"] };
      },
    });
    await postPersonMessage({ db: f.db, pubsub: f.pubsub }, f.owner.id, f.org.id, f.general.id, {
      body: `@dev keep track of ${ISSUE}`,
    });
    await drainOutbox(f.db, f.handlers);
    const results = (await f.db.select().from(schema.agentRunSteps))
      .filter((s) => s.kind === "tool_result")
      .map((s) => s.data as { name: string; content: string; isError: boolean });
    expect(results.map((r) => [r.name, r.isError])).toEqual([
      ["remember", false],
      ["search_context", false],
      ["expand", false],
      ["update_memory", false],
      ["remember", true],
    ]);
    expect(results[1]?.content).toContain(`(source: ${ISSUE})`);
    expect(results[2]?.content).toContain(`The billing export bug is tracked in issue 12 (source: ${ISSUE})`);
    expect(results[4]?.content).toContain("credential");
    const current = (await f.db.select().from(schema.contextItems)).filter((i) => i.status === "active");
    expect(current.map((i) => [i.content, i.link])).toEqual([["The billing export bug (issue 12) is fixed", ISSUE]]);
  });

  test("a run's memory shows the link; the same fact saved again with a link adopts it", async () => {
    f = await setup();
    const save = (link?: string) =>
      consolidateItem(f.db, {
        orgId: f.org.id,
        kind: "fact",
        scopeType: "channel",
        scopeId: f.general.id,
        channelIds: [f.general.id],
        subject: "launch plan",
        content: "The launch plan is in the Drive file Launch plan",
        link,
      });
    const first = await save();
    expect(first.item.link).toBeNull();
    const again = await save("drive file 0f3c2a");
    expect(again).toMatchObject({ action: "merged", item: { id: first.item.id, link: "drive file 0f3c2a" } });
    await drainOutbox(f.db, f.handlers);
    const memory = await retrieveForRun(f.context, {
      orgId: f.org.id,
      agentId: f.agent.id,
      channelId: f.general.id,
      text: "where is the launch plan?",
    });
    expect(memory.text).toContain("Launch plan (source: drive file 0f3c2a)");
    const [row] = await f.db.select().from(schema.contextItems).where(eq(schema.contextItems.id, first.item.id));
    expect(row?.link).toBe("drive file 0f3c2a");
  });

  test("after outside content, a link to an address no person wrote is dropped and the fact still saved", async () => {
    f = await setup({ contextTools: true });
    // The channel relays a page @dev read: its runs count as having read outside content (ADR 0117).
    await insertMessage(f.db, {
      orgId: f.org.id,
      channelId: f.general.id,
      author: { type: "agent", agentId: f.agent.id, runId: null, hop: 1, stretchId: null },
      body: "Issue 12 says the billing export fails on empty months.",
      meta: { readOutside: true },
    });
    const out = await call(await runOn("@dev what does issue 12 say?"), "remember", {
      content: "The billing export bug is tracked in issue 12",
      basis: "found",
      link: ISSUE,
    });
    expect(out.isError).toBeFalsy();
    expect(out.content).toContain("The link was left out");
    expect((await active()).map((i) => [i.content, i.link])).toEqual([
      ["The billing export bug is tracked in issue 12", null],
    ]);
  });

  test("a person's edit, Tornar do time and the nightly dedup keep the link; update_memory with an empty link removes it", async () => {
    f = await setup({ contextTools: true });
    const mine = await insertContextItem(
      f.db,
      agentFact("The launch plan is in the Drive file Launch plan", "drive 0f3c"),
    );
    const edited = await editContextItem(f.db, f.owner.id, f.org.id, mine.id, {
      content: "The launch plan for March is in the Drive file Launch plan",
    });
    expect(edited.link).toBe("drive 0f3c");
    const team = await makeTeamMemory(f.db, f.owner.id, f.org.id, edited.id);
    expect(team.link).toBe("drive 0f3c");

    const older = await insertContextItem(f.db, agentFact("Deploys go out on Tuesday after the review"));
    await insertContextItem(
      f.db,
      agentFact("Deploys go out on Tuesday after the review", "https://docs.example.com/deploys"),
    );
    await consolidateOrg(f.context, f.org.id);
    const kept = (await active()).find((i) => i.id === older.id);
    expect(kept?.link).toBe("https://docs.example.com/deploys");

    const out = await call(await runOn("@dev that doc moved, drop the link"), "update_memory", {
      item_id: older.id,
      content: "Deploys go out on Tuesday after the review",
      link: "",
    });
    expect(out.isError).toBeFalsy();
    const now = (await active()).filter((i) => i.content.startsWith("Deploys"));
    expect(now.map((i) => i.link)).toEqual([null]);
  });
});
