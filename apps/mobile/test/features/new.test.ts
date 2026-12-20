import { describe, expect, test } from "bun:test";
import type { Agent, DirectMessage } from "@agenteschat/client";
import { createsRoutinesFor } from "@agenteschat/client/lib/audience";
import { buildConversations } from "../../src/features/chats/logic";
import {
  AGENT_NAMES,
  askTargets,
  chatDirectory,
  createItems,
  recipientPage,
  suggestAgentName,
} from "../../src/features/new/logic";
import { agent, at } from "./fixtures";

const dm = (channelId: string, who: { type: "agent" | "person"; id: string }, minutesAgo: number | null) =>
  ({
    channelId,
    with: { ...who, name: who.id, handle: who.id },
    lastMessage:
      minutesAgo === null
        ? null
        : { id: `m-${channelId}`, body: "oi", createdAt: at(minutesAgo), authorType: "person" },
    unread: 0,
  }) satisfies DirectMessage;

const rows = (dms: DirectMessage[]) => buildConversations({ channels: [], dms, threads: [] });

describe("New: the agents in its row", () => {
  const theo = agent({ id: "theo", name: "Theo" });
  const nina = agent({ id: "nina", name: "Nina" });
  const ada = agent({ id: "ada", name: "Ada" });
  const iris = agent({ id: "iris", name: "Iris" });

  test("the agent you talked to last comes first, then by recency, then the rest by name", () => {
    const list = askTargets(
      [theo, nina, ada, iris],
      rows([
        dm("d1", { type: "agent", id: "nina" }, 120),
        dm("d2", { type: "agent", id: "theo" }, 5),
        dm("d3", { type: "person", id: "theo" }, 1),
        dm("d4", { type: "agent", id: "iris" }, null),
      ]),
    );
    expect(list.map((a) => a.id)).toEqual(["theo", "nina", "ada", "iris"]);
  });

  test("agents that don't talk to you are left out; nobody talked to means by name", () => {
    const list = askTargets([theo, { ...nina, canTalk: false }, ada], []);
    expect(list.map((a) => a.id)).toEqual(["ada", "theo"]);
  });
});

describe("New: the search for a person or an agent", () => {
  const theo = agent({ id: "theo", name: "Theo", role: "Vendas" });
  const ada = agent({ id: "ada", name: "Ada", role: "Dev", handle: "ada-dev" });
  const quiet = agent({ id: "quiet", name: "Bia", canTalk: false });
  const people = [
    { userId: "me", name: "Ana Lima" },
    { userId: "u2", name: "Carla Souza" },
    { userId: "u3", name: "Bruno Reis" },
  ];

  const find = chatDirectory([theo, quiet, ada], people, "me");

  test("no words: every agent that talks to you and every other person, each by name", () => {
    const found = find("");
    expect(found.agents.map((a) => a.id)).toEqual(["ada", "theo"]);
    expect(found.people.map((p) => p.userId)).toEqual(["u3", "u2"]);
  });

  test("agents match by name, role or handle; people by name, ignoring case and accents", () => {
    expect(find("vendas").agents.map((a) => a.id)).toEqual(["theo"]);
    expect(find("ADA-D").agents.map((a) => a.id)).toEqual(["ada"]);
    expect(find("sóuza").people.map((p) => p.userId)).toEqual(["u2"]);
    expect(find("lima").people).toEqual([]);
  });
  test("a single directory survives clears and repeated matches without changing the source order", () => {
    const same = { ...ada, id: "other" };
    const source = [theo, same, quiet, ada];
    const search = chatDirectory(source, people.values(), "me");
    expect(search("  ADA  ").agents).toEqual([same, ada]);
    expect(search("vendas").agents).toEqual([theo]);
    expect(search(" ").agents).toEqual([same, ada, theo]);
    expect(search("BIA").agents).toEqual([]);
    expect(search("bruno").people).toEqual([people[2]]);
    expect(search("Lima").people).toEqual([]);
    expect(source).toEqual([theo, same, quiet, ada]);
  });

  test("only the visible batch is mounted, and a query can still reach the last person", () => {
    const large = Array.from({ length: 1000 }, (_, i) => ({
      userId: String(i),
      name: `User ${String(i).padStart(3, "0")}`,
    }));
    const search = chatDirectory([], large, null);
    const rows = search("").people;
    const first = recipientPage(rows, 1);
    expect(first.shown.length).toBe(16);
    expect(first.remaining).toBe(984);
    expect(recipientPage(rows, 2).shown.slice(0, 16)).toEqual(first.shown);
    expect(recipientPage(rows, 63)).toEqual({ shown: rows, remaining: 0 });
    expect(recipientPage(search("999").people, 1)).toEqual({ shown: [large[999]], remaining: 0 });
    expect(recipientPage([], 1)).toEqual({ shown: [], remaining: 0 });
  });
});

describe("New: what its Create list offers", () => {
  const all = ["create_agents", "create_channels", "post", "manage_routines", "edit_wiki", "invite_people"] as const;

  test("everything, in order, for who may do it all", () => {
    expect(createItems({ permissions: all }, { createsRoutines: true })).toEqual([
      "agent",
      "channel",
      "task",
      "routine",
      "wiki",
      "invite",
    ]);
  });

  test("nothing without its permission (a conversation starts from the search, not from this list)", () => {
    expect(createItems({ permissions: [] }, { createsRoutines: false })).toEqual([]);
    expect(createItems(null, { createsRoutines: false })).toEqual([]);
  });

  test("a routine for who may make one for some agent (its owner's too), never for the permission alone", () => {
    expect(createItems({ permissions: ["post"] }, { createsRoutines: true })).toEqual(["task", "routine"]);
    // "Create routines" reaches only the agents whose audience takes the person (ADR 0085 addendum of 2026-11-17).
    expect(createItems({ permissions: all }, { createsRoutines: false })).toEqual([
      "agent",
      "channel",
      "task",
      "wiki",
      "invite",
    ]);
  });

  test("a routine asks its agent on its creator's behalf: setting up its routines without talking to it makes none", () => {
    // A named editor of an agent that doesn't answer them sets up its routines (ADR 0085 addendum of 2026-11-17), yet
    // the server makes a routine only for who it answers (`createsRoutinesFor`).
    const editorOnly = agent({ id: "nina", name: "Nina", canManageRoutines: true, canTalk: false });
    const answers = agent({ id: "theo", name: "Theo", canManageRoutines: true });
    // What New and Routines read from the directory.
    const offered = (agents: Agent[]) =>
      createItems({ permissions: ["post"] }, { createsRoutines: agents.some((a) => createsRoutinesFor(a)) });
    expect(offered([editorOnly])).toEqual(["task"]);
    expect(offered([editorOnly, answers])).toEqual(["task", "routine"]);
  });

  test("no new agent in a workspace being deleted, as on the web", () => {
    const deletion = { dueAt: null, requestedAt: null, requestedBy: null };
    expect(createItems({ permissions: all, deletion }, { createsRoutines: true })).not.toContain("agent");
  });
});

describe("New agent: the suggested name", () => {
  test("the first name nobody uses, ignoring case and accents", () => {
    expect(suggestAgentName([])).toBe(AGENT_NAMES[0]);
    expect(suggestAgentName(["lu", "NÍNA"])).toBe("Theo");
  });

  test("all taken: the first name with a number", () => {
    expect(suggestAgentName(["Lu", "Ana"], ["Lu", "Ana"])).toBe("Lu 2");
    expect(suggestAgentName(["Lu", "Lu 2"], ["Lu"])).toBe("Lu 3");
  });
});
