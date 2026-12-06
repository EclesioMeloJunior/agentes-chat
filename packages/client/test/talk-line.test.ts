import { describe, expect, test } from "bun:test";
import type { AgentAction } from "../src/api/types";
import { consultPair, consultPivot, handOffOf } from "../src/lib/consult-group";
import { shownReceipts } from "../src/lib/shown-receipts";
import { talkFolds, talkNoticeOf, talkSides, talkStateOfPair, talkStateOfWork } from "../src/lib/talk-line";

const handOff = (askerAgentId: string, agentId: string, consultationId: string, status = "open") => ({
  notice: {
    kind: "hand_off",
    text: '"x"',
    from: `@${askerAgentId}`,
    refs: { consultationId, askerAgentId, agentId, kind: "question", question: "Relatório de outubro", status },
  },
});
const plain = { notice: { kind: "joined", text: "", refs: {} } };

describe("one agent asking another is one line", () => {
  test("another agent's request and an answer with its question are talk rows; other notices aren't", () => {
    expect(talkNoticeOf(handOff("theo", "atlas", "c1"))).toMatchObject({
      askerId: "theo",
      askedId: "atlas",
      handed: true,
    });
    const answer = {
      notice: {
        kind: "consult_reply",
        text: "written for the asking agent",
        from: "@infra",
        refs: { consultationId: "c2", askerAgentId: "dev", agentId: "infra", question: "Q?", status: "answered" },
      },
    };
    expect(talkNoticeOf(answer)).toMatchObject({ askerId: "dev", askedId: "infra", handed: false });
    expect(talkNoticeOf(plain)).toBeNull();
    expect(talkNoticeOf(undefined)).toBeNull();
  });

  test("rows next to each other asking one agent fold into one line, its askers each once", () => {
    const rows = [
      { id: "a", meta: handOff("theo", "atlas", "c1") },
      { id: "b", meta: handOff("iris", "atlas", "c2") },
      { id: "c", meta: handOff("theo", "atlas", "c3") },
      { id: "d", meta: handOff("iris", "atlas", "c4") },
    ];
    const { groups, folded } = talkFolds(rows);
    expect([...groups.keys()]).toEqual(["a"]);
    expect([...folded]).toEqual(["b", "c", "d"]);
    expect(talkSides(groups.get("a") ?? [])).toEqual({ askers: ["theo", "iris"], asked: ["atlas"] });
  });

  test("one agent asking several folds the other way; any other row between breaks the run", () => {
    const { groups } = talkFolds([
      { id: "a", meta: handOff("theo", "atlas", "c1") },
      { id: "b", meta: handOff("theo", "ada", "c2") },
      { id: "x", meta: plain },
      { id: "c", meta: handOff("iris", "rio", "c3") },
    ]);
    expect(talkSides(groups.get("a") ?? [])).toEqual({ askers: ["theo"], asked: ["atlas", "ada"] });
    // Alone after the break: no fold.
    expect(groups.has("c")).toBe(false);
  });

  test("rows with nothing in common on one side stay apart", () => {
    const { groups } = talkFolds([
      { id: "a", meta: handOff("theo", "atlas", "c1") },
      { id: "b", meta: handOff("iris", "ada", "c2") },
    ]);
    expect(groups.size).toBe(0);
  });

  test("its dialog offers one choice per asker when several asked one agent", () => {
    expect(consultPivot([{ agentId: "theo", consultedAgentId: "atlas" }])).toBe("theo");
    expect(
      consultPivot([
        { agentId: "theo", consultedAgentId: "atlas" },
        { agentId: "iris", consultedAgentId: "atlas" },
      ]),
    ).toBe("atlas");
  });
});

describe("the state word shows only while it isn't done", () => {
  test("from the pair: at work, waiting on you, failed, nothing once answered", () => {
    expect(talkStateOfPair({ word: { key: "chat.consultPair.asking" }, tone: "live" })).toEqual({
      key: "chat.consultPair.asking",
      tone: "working",
    });
    expect(talkStateOfPair({ word: { key: "chat.consultPair.waitingYourApproval" }, tone: "you" })?.tone).toBe(
      "waiting",
    );
    expect(talkStateOfPair({ word: { key: "chat.consultPair.waitingComputer" }, tone: "wait" })?.tone).toBe("working");
    expect(talkStateOfPair({ word: { key: "chat.consultPair.noAnswer" }, tone: "bad" })?.tone).toBe("failed");
    expect(talkStateOfPair({ word: null, tone: null })).toBeNull();
    // A note that reached its agent is done: its "delivered" isn't said on the line.
    expect(talkStateOfPair({ word: { key: "chat.consultPair.delivered" }, tone: null })).toBeNull();
  });

  test("an answered hand-off says no word", () => {
    const now = Date.parse("2026-11-14T13:40:00.000Z");
    const done = handOffOf(handOff("theo", "atlas", "c1", "answered"));
    const pair = done ? consultPair([done.item], now) : null;
    expect(pair && talkStateOfPair(pair)).toBeNull();
  });

  test("from handed work: every state, amber only for the reader's own", () => {
    const w = { requestedByUserId: "me", question: null } as const;
    expect(talkStateOfWork({ ...w, status: "done", state: null }, "me")).toBeNull();
    expect(talkStateOfWork({ ...w, status: "failed", state: null }, "me")).toMatchObject({ tone: "failed" });
    expect(talkStateOfWork({ ...w, status: "canceled", state: null }, "me")).toMatchObject({ tone: "failed" });
    expect(talkStateOfWork({ ...w, status: "queued", state: null }, "me")?.key).toBe("chat.consultPair.queued");
    expect(talkStateOfWork({ ...w, status: "live", state: "working" }, "me")?.key).toBe("chat.consultPair.working");
    expect(talkStateOfWork({ ...w, status: "live", state: "waiting_approval" }, "me")).toEqual({
      key: "chat.consultPair.waitingYourApproval",
      tone: "waiting",
    });
    expect(talkStateOfWork({ ...w, status: "live", state: "waiting_approval" }, "other")?.tone).toBe("working");
    expect(
      talkStateOfWork(
        {
          ...w,
          status: "live",
          state: "waiting_input",
          question: { text: "?", messageId: null, requestedForUserId: "x" },
        },
        "me",
      )?.key,
    ).toBe("chat.consultPair.waitingInput");
    expect(talkStateOfWork({ ...w, status: "live", state: "waiting_computer" }, "me")?.key).toBe(
      "chat.consultPair.waitingComputer",
    );
  });
});

describe("receipts under a reply (shownReceipts)", () => {
  const action = (kind: string, id = "t1") => ({ kind, target: { id } }) as unknown as AgentAction;
  test("never what it learned or how it works: its own words say that", () => {
    const list = [
      action("memory.saved"),
      action("memory.updated"),
      action("memory.forgotten"),
      action("skill.created"),
      action("skill.updated"),
      action("issue.created"),
    ];
    expect(shownReceipts({ actions: list, meta: {} }).map((a) => a.kind)).toEqual(["issue.created"]);
  });

  test("not a task it handed on (its chip stands for it), nor a change its card already applied", () => {
    const handed = { tasks: [{ issueId: "t1", number: 3, title: "x", channelId: "c", rootId: "r" }] };
    expect(shownReceipts({ actions: [action("issue.created", "t1")], meta: handed })).toEqual([]);
    expect(shownReceipts({ actions: [action("issue.created", "t2")], meta: handed })).toHaveLength(1);
    expect(shownReceipts({ actions: null, meta: null })).toEqual([]);
  });
});
