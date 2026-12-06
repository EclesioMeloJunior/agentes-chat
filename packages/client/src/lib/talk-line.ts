import type { WorkView } from "../api/types";
import { type ConsultPair, type ConsultPairItem, handOffOf, pairItemOf } from "./consult-group";
import { consultationOfNotice } from "./notices";

/**
 * One agent asking another, drawn the same way wherever it shows (a reply's questions, a hand-off under the reply that
 * handed it, another agent's request in a DM, an answer far from its reply, a mention passed on by direct message):
 * "Theo ⇄ Atlas", centred, with no subject, place, time or preview. A state word follows only while it isn't done.
 * The web's `AgentTalkLine` and the phone's draw it; a click opens the two agents' conversation.
 */

export type AgentTalkTone = "working" | "waiting" | "failed";

export interface AgentTalkState {
  key: string;
  values?: { done: number; total: number };
  /** `working`: the agent's colour; `waiting`: amber, it waits on the reader; `failed`: red. */
  tone: AgentTalkTone;
}

/** The pair's word as the line says it: none once it came back. */
export function talkStateOfPair(pair: Pick<ConsultPair, "word" | "tone">): AgentTalkState | null {
  if (!pair.word || pair.tone === null) return null;
  const tone: AgentTalkTone = pair.tone === "you" ? "waiting" : pair.tone === "bad" ? "failed" : "working";
  return { key: pair.word.key, ...(pair.word.values ? { values: pair.word.values } : {}), tone };
}

/** A handed work's word, said only until it is done. `meId`: the reader, whose own approval or answer turns it amber. */
export function talkStateOfWork(
  w: Pick<WorkView, "status" | "state" | "requestedByUserId" | "question">,
  meId: string | null,
): AgentTalkState | null {
  if (w.status === "done") return null;
  if (w.status === "failed") return { key: "chat.consultPair.notFinished", tone: "failed" };
  if (w.status === "canceled") return { key: "chat.consultPair.stopped", tone: "failed" };
  if (w.status === "queued" || w.state === "queued") return { key: "chat.consultPair.queued", tone: "working" };
  const mine = Boolean(meId && w.requestedByUserId === meId);
  if (w.state === "waiting_approval")
    return mine
      ? { key: "chat.consultPair.waitingYourApproval", tone: "waiting" }
      : { key: "chat.consultPair.waitingApproval", tone: "working" };
  if (w.state === "waiting_input") {
    const forMe = w.question?.requestedForUserId ? w.question.requestedForUserId === meId : mine;
    return forMe
      ? { key: "chat.consultPair.waitingYourAnswer", tone: "waiting" }
      : { key: "chat.consultPair.waitingInput", tone: "working" };
  }
  if (w.state === "waiting_computer") return { key: "chat.consultPair.waitingComputer", tone: "working" };
  return { key: "chat.consultPair.working", tone: "working" };
}

/** A conversation row that is one agent asking another: another agent's request here, or an answer with its question. */
export interface TalkNotice {
  askerId: string;
  askedId: string;
  item: ConsultPairItem & { agentId: string };
  /** Another agent's request in the DM of the agent it went to: nothing about its state until it ends. */
  handed: boolean;
}

export function talkNoticeOf(meta: Record<string, unknown> | undefined): TalkNotice | null {
  const handed = handOffOf(meta);
  if (handed)
    return {
      askerId: handed.askerId,
      askedId: handed.item.consultedAgentId,
      item: { ...handed.item, agentId: handed.askerId },
      handed: true,
    };
  const answered = consultationOfNotice(meta);
  if (answered)
    return {
      askerId: answered.askerId,
      askedId: answered.consultation.agentId,
      item: { ...pairItemOf(answered.consultation), agentId: answered.askerId },
      handed: false,
    };
  return null;
}

/** Each agent once, in the order first seen. */
const unique = (ids: readonly string[]) => [...new Set(ids)];

/**
 * Talk rows next to each other with one agent in common on the same side fold into one line: "Theo and Iris ⇄
 * Atlas", "Theo ⇄ Atlas and Iris". `rows`: the rows as drawn, in order (any other row between two breaks the run).
 * `groups`: by the first row's id, every talk row it stands for (two or more); `folded`: the ids that draw nothing.
 */
export function talkFolds(rows: readonly { id: string; meta?: Record<string, unknown> }[]): {
  groups: Map<string, TalkNotice[]>;
  folded: Set<string>;
} {
  const groups = new Map<string, TalkNotice[]>();
  const folded = new Set<string>();
  let run: TalkNotice[] | null = null;
  for (const row of rows) {
    const talk = talkNoticeOf(row.meta);
    const joins =
      talk !== null &&
      run !== null &&
      run[0]?.handed === talk.handed &&
      (run.every((x) => x.askedId === talk.askedId) || run.every((x) => x.askerId === talk.askerId));
    if (talk && run && joins) {
      run.push(talk);
      folded.add(row.id);
      continue;
    }
    run = talk ? [talk] : null;
    if (run) groups.set(row.id, run);
  }
  for (const [id, list] of groups) if (list.length < 2) groups.delete(id);
  return { groups, folded };
}

/** Who asked and who was asked across folded talk rows, each agent once, in the order first seen. */
export function talkSides(list: readonly Pick<TalkNotice, "askerId" | "askedId">[]): {
  askers: string[];
  asked: string[];
} {
  return { askers: unique(list.map((x) => x.askerId)), asked: unique(list.map((x) => x.askedId)) };
}
