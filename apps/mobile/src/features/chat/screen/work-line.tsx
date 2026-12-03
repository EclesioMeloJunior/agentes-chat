import { type LiveConsult, type RunConsultation, TYPING_LINGER_MS, typingIn } from "@agenteschat/client";
import { consultDetails, lineStep } from "@agenteschat/client/lib/activity";
import { handoffAsk } from "@agenteschat/client/lib/agent-work";
import { type ComponentProps, createContext, memo, useContext, useMemo, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { LivePause } from "@/agent/live";
import { usePresenceOf } from "../../status/hooks";
import { AskBar } from "../asks";
import { TypingLine, WorkingLine } from "../LiveRows";
import { type LiveTyping, useLiveTyping } from "../live";
import { ReturnLine, useReturnsHere } from "../Returns";
import type { ValueStore } from "./hooks";

/**
 * The questions and hand-offs out from here, for the line above the composer and the header's pill, with what the
 * workspace's presence says of the other agent: its step, what it waits on, or what waits on me (its work for me, when
 * that work is the hand-off's run, says so before the list does). Read where they are drawn: the presence list changes
 * with any agent in the workspace, and the whole conversation was drawn again with each change.
 */
export function useLineConsults(consults: LiveConsult[], consultData: RunConsultation[] | undefined) {
  const { t } = useTranslation();
  const presence = usePresenceOf();
  return useMemo(
    () =>
      consults.map((x) => ({
        ...x,
        ...consultDetails(
          x,
          consultData ?? [],
          (id, run) => handoffAsk(presence.agent(id)?.work, run),
          (id) => lineStep(t, presence.agent(id)?.status?.status),
        ),
      })),
    [consults, consultData, presence, t],
  );
}

/** The requests' line above the composer (`AskBar`), with the work going on here as the working line tells it. */
export const LineAskBar = memo(function LineAskBar({
  consults,
  consultData,
  ...bar
}: Omit<ComponentProps<typeof AskBar>, "consults"> & {
  consults: LiveConsult[];
  consultData: RunConsultation[] | undefined;
}) {
  return <AskBar {...bar} consults={useLineConsults(consults, consultData)} />;
});

/**
 * Who works here (`WorkingLine`): the conversation's last line, or above the composer while there is no conversation
 * yet. On its own: the workspace's presence redraws this line, never the conversation.
 */
export const LiveWorkingLine = memo(function LiveWorkingLine({
  consults,
  consultData,
  ...line
}: Omit<ComponentProps<typeof WorkingLine>, "consults"> & {
  consults: LiveConsult[];
  consultData: RunConsultation[] | undefined;
}) {
  const lineConsults = useLineConsults(consults, consultData);
  // At the list's end, out of sight while the person reads more than a screen above it: its faces and rings hold still.
  const away = useFooterAway();
  return (
    <LivePause paused={away}>
      <WorkingLine {...line} consults={lineConsults} />
    </LivePause>
  );
});

/**
 * Who types or records here, in this conversation or this thread (never me), as on the web: the line above the
 * composer (`TypingLine`), apart from the agents' working line. On its own: someone typing redraws this line alone.
 * Someone stays `TYPING_LINGER_MS` past their last frame, so a pause doesn't make it blink; their message ends it.
 */
export const LiveTypingLine = memo(function LiveTypingLine({
  typing,
  meId,
  threadId,
}: {
  typing: LiveTyping;
  meId: string | null;
  threadId: string | null;
}) {
  const typingNow = useLiveTyping(typing);
  const typers = useMemo(
    () => typingIn(typingNow, typing.channelId, Date.now() - TYPING_LINGER_MS, meId ?? undefined, threadId),
    [typingNow, typing.channelId, meId, threadId],
  );
  return <TypingLine typing={typers} />;
});

export type WorkLine = ComponentProps<typeof LiveWorkingLine>;

/**
 * Whether the person reads more than a screen above the list's end (`FollowEnd`'s `far`), for the line at that end:
 * none outside the list (the line above the composer, while there is no conversation yet, always shows).
 */
export const FooterAwayContext = createContext<ValueStore<boolean> | null>(null);

const noAway = () => () => undefined;
const notAway = () => false;

function useFooterAway(): boolean {
  const store = useContext(FooterAwayContext);
  return useSyncExternalStore(store?.subscribe ?? noAway, store?.get ?? notAway, store?.get ?? notAway);
}

/** The working line the conversation ends with, as the screen has it now: null while it has none to show. */
export const WorkLineContext = createContext<WorkLine | null>(null);

/** The list's footer: it redraws with the work going on (through `WorkLineContext`), the list never does. */
function WorkFooter() {
  const line = useContext(WorkLineContext);
  return line ? <LiveWorkingLine {...line} /> : null;
}

/** One element for the screen's whole life: a new footer each time would redraw the list with every step of work. */
export const WORK_FOOTER = <WorkFooter />;

/** The returns agents set here, at rest in the working line's place (`ReturnLine`), read where they are drawn. */
export function HereReturns({
  channelId,
  threadId,
  onOpen,
  style,
}: {
  channelId: string;
  threadId: string | null;
  onOpen: () => void;
  style?: ComponentProps<typeof ReturnLine>["style"];
}) {
  const returns = useReturnsHere(channelId, threadId);
  return returns.length > 0 ? <ReturnLine returns={returns} onOpen={onOpen} style={style} /> : null;
}
