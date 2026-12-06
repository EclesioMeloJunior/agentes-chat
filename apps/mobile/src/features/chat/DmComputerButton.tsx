import { type EntryWords, entryLine, entryState } from "@agenteschat/client/lib/agent-computer";
import { computerName } from "@agenteschat/client/lib/computer";
import { isPersonal } from "@agenteschat/client/lib/workspace-mode";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useOrg } from "@/providers/org";
import type { HeaderAction } from "@/ui";
import { openComputer } from "../computer/AgentComputerRow";
import { useAgentComputer } from "../computer/useAgentComputer";
import { useDirectory } from "../shared/hooks";
import { computerStanding } from "./bar-layout";

/**
 * The agent's computer when this person may watch it and it has one, else null: a self-hosted agent with no computer
 * yet has nothing to open from a conversation (its profile offers to pick one).
 */
export function useWatchableComputer(agentId: string) {
  const view = useAgentComputer(agentId);
  const f = view.facts;
  if (!view.ready || view.forbidden || !f || entryState(f).kind === "noComputer") return null;
  return view;
}

/** The entry's states worth hearing on the button (the web's dot): someone is needed there, or it's in use. */
const SAYS: ReadonlySet<string> = new Set(["needsYou", "needsOther", "working", "you", "other"]);

/**
 * How the entry stands, in the profile's words (`entryLine`) whatever the state, and whether that state is one worth
 * hearing on the button (`SAYS`); `standing`, the line iOS's "…" menu says (`computerStanding`: only while someone is
 * needed there or holds it, or it can't be used, so its words never change as a reply starts or ends, which would set
 * the bar again under a menu being read, ADR 0128 addendum); null while there is no computer to open.
 */
function useComputerEntry(agentId: string): { says: boolean; line: string; standing: string | null } | null {
  const { t, i18n } = useTranslation();
  const { org } = useOrg();
  const dir = useDirectory();
  const view = useWatchableComputer(agentId);
  const f = view?.facts;
  if (!f) return null;
  const entry = entryState(f);
  const words: EntryWords = {
    edition: f.edition,
    locale: i18n.language,
    computer: computerName(t, org?.name ?? "", view.machine, isPersonal(org)),
    lastSeenAt: null,
    person: (id) => dir.nameOf({ type: "person", id }) || t("channel.unknownPerson"),
    step: null,
    emailPromised: false,
  };
  return {
    says: SAYS.has(entry.kind),
    line: entryLine(t, entry, words),
    standing: computerStanding(t, entry, words),
  };
}

/** What a screen reader hears with the DM header's computer entry (the web's dot), "" when nothing worth hearing. */
export function useComputerSays(agentId: string) {
  const entry = useComputerEntry(agentId);
  return entry?.says ? entry.line : "";
}

/**
 * The entry's words (with what a screen reader hears of its state) and the line iOS's "…" menu says under "Computer"
 * (`computerStanding`, null in other states), null while there is no computer to open.
 */
function useComputerWords(agentId: string) {
  const { t } = useTranslation();
  const entry = useComputerEntry(agentId);
  if (!entry) return null;
  const label = entry.says ? `${t("agentComputer.button")}, ${entry.line}` : t("agentComputer.button");
  return { label, line: entry.standing };
}

/** Opens the agent's computer full screen from its conversation (`onOpen`: the conversation keeps its place first). */
export function openDmComputer(agentId: string, onOpen?: () => void) {
  onOpen?.();
  openComputer(agentId);
}

/**
 * "Computador" in an agent's DM header, as the web's: for whoever may watch the agent's computer (the profile's entry
 * shows to the same people) once it has one, it opens it full screen; while the agent needs someone there or works on
 * it, a screen reader hears that too. The conversation builds its bar's actions, and the hooks that say whether there
 * is a computer to open need the agent, so this tells `onWords` its words, null when none, and `onLine` the line iOS's
 * "…" menu says under its "Computer": how it stands while someone is needed there or holds it, or it can't be used
 * (`computerStanding`), null otherwise.
 */
export function DmComputerWords({
  agentId,
  onWords,
  onLine,
}: {
  agentId: string;
  onWords: (words: string | null) => void;
  onLine?: ((line: string | null) => void) | undefined;
}) {
  const words = useComputerWords(agentId);
  const label = words?.label ?? null;
  const line = words?.line ?? null;
  useEffect(() => {
    onWords(label);
  }, [label, onWords]);
  useEffect(() => () => onWords(null), [onWords]);
  useEffect(() => {
    onLine?.(line);
  }, [line, onLine]);
  useEffect(() => () => onLine?.(null), [onLine]);
  return null;
}

/** The entry as one of the bar's system buttons, with the words `DmComputerWords` told. */
export const dmComputerAction = (agentId: string, words: string, onOpen?: () => void): HeaderAction => ({
  icon: "laptop",
  sf: "laptopcomputer",
  label: words,
  onPress: () => openDmComputer(agentId, onOpen),
});
