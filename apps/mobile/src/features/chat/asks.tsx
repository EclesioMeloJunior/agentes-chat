import {
  type AgentProposalCard,
  type BrowserHandoff,
  browserHandoffOf,
  handoffIsMine,
  handoffScreen,
  type LiveConsult,
  type LiveRun,
  type Message,
  type SecretRequest,
  useApproval,
  useBrowserHandoff,
} from "@agenteschat/client";
import { agentProposalOf, proposalStatus } from "@agenteschat/client/lib/action-cards";
import { questionWaitsOn } from "@agenteschat/client/lib/agent-questions";
import { askKindWords } from "@agenteschat/client/lib/approval-words";
import { capitalize } from "@agenteschat/client/lib/format";
import { can } from "@agenteschat/client/lib/permissions";
import { secretLabel } from "@agenteschat/client/lib/secret-requests";
import { LinearGradient } from "expo-linear-gradient";
import {
  type ComponentRef,
  createContext,
  memo,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, Text as RNText, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, LayoutAnimationConfig } from "react-native-reanimated";
import { useOrg } from "@/providers/org";
import { Sky } from "@/sky/Sky";
import {
  CHROME_MAX_SCALE,
  EventPill,
  EventPillAction,
  EventPillText,
  FADE_OUT,
  Icon,
  type IconName,
  InfoHint,
  LineIcon,
  MESSAGE_CARD_X,
  motion,
  Text,
  TOUCH,
  useReducedMotion,
  useTheme,
} from "@/ui";
import { rippleOf } from "@/ui/ripple";
import { SparkCheck } from "@/ui/SparkCheck";
import { os } from "@/ui/Text";
import { weightOn, weights } from "@/ui/type-scale";
import { approvalTitleText } from "../approvals/parts";
import { useBubbleHead, useBubblePart } from "../shared/bubble-part";
import { AgentFace } from "../shared/Face";
import { useColors, useDirectory, useMeId, useOrgId } from "../shared/hooks";
import { agentLook } from "../shared/logic";
import { ownsIn } from "../shared/owner";
import { tapHaptic } from "../shared/parts";
import {
  type AskKind,
  type AskStore,
  type AwayAsk,
  approvalMayWait,
  cardShows,
  type Measurable,
  mayAsk,
  type PendingAsk,
  secretRequestOf,
  timerDelay,
} from "./ask-store";
import { LineStop } from "./LiveRows";
import { approvalIdOf, lineStops, markedParts, markName, parseInline, questionOf, workingEntries } from "./logic";
import { useCardTop, useMessageCardCorners, useMessageCardFrame, useOwnTop } from "./look";
import { Spans } from "./MessageSpans";
import { useRowDirectory } from "./row-data";
import { withOpacity } from "./turn";
import { WaitMark } from "./WaitMark";

/**
 * A request in the conversation (an approval, a secret, a question, help in the agent's browser or on its
 * computer, a proposal) is one card for all: what it asks in a small label with its state, the agent's own
 * words, the thing it is about in a well (whole under "Ver …"), then the decision. Nothing counts down on it
 * (ADR 0273). Decided, it is one quiet line (`AskDone`). While one waits out of view, the line above the composer
 * says so and takes the person to it. What waits and what shows is kept in `ask-store.ts`.
 */

const AskStoreContext = createContext<AskStore | null>(null);

const ANDROID = Platform.OS === "android";

export function AskStoreProvider({ store, children }: { store: AskStore; children: ReactNode }) {
  return <AskStoreContext.Provider value={store}>{children}</AskStoreContext.Provider>;
}

/** The conversation's requests (null outside a conversation: a card elsewhere reports nothing). */
export const useAskStore = () => useContext(AskStoreContext);

/**
 * How a card or a pill comes in where it loads on its own (a mission's page, an agent's screen): it fades in. In a
 * conversation it never does: the list mounts its rows again as they scroll back into view, and a new row already
 * rises in once when it arrives (`ChatScreen`'s fresh rows), so a fade of its own replayed on every scroll.
 */
const CARD_IN = FadeIn.duration(300);
const PILL_IN = FadeIn.duration(160);
/** What a card or a pill shows later, on screen (its details opened, how it ended): it fades in where it stands. */
const PART_IN = FadeIn.duration(220);
/*
 * A card deciding (as the web's `useMorph`): its buttons fade out where they were and how it ended fades in 70ms later.
 * Its height doesn't glide: the list sizes the row.
 */
const ANSWER_IN = FadeIn.duration(motion.base).delay(70);

/** The entrance of a card or a pill: none in a conversation (see `CARD_IN`) or with reduced motion. */
function useEntrance(entering: typeof CARD_IN) {
  const reduced = useReducedMotion();
  const inConversation = useAskStore() !== null;
  return reduced || inConversation ? undefined : entering;
}

/** The first request waiting out of view, redrawn only when that changes. */
export function useAwayAsk(store: AskStore): AwayAsk | null {
  return useSyncExternalStore(store.subscribe, store.getAway, store.getAway);
}

/** Whether `at` has passed, turning true right at that moment: one timer to it, no polling. */
export function useExpired(at: string | null | undefined): boolean {
  const ms = at ? Date.parse(at) : Number.NaN;
  const [now, setNow] = useState(Date.now);
  const expired = Number.isFinite(ms) && now >= ms;
  useEffect(() => {
    if (!Number.isFinite(ms) || expired) return;
    let timer: ReturnType<typeof setTimeout>;
    // A time farther away than a timer reaches is waited for in steps.
    const wait = () => {
      timer = setTimeout(() => (Date.now() >= ms ? setNow(Date.now()) : wait()), timerDelay(ms, Date.now()));
    };
    wait();
    return () => clearTimeout(timer);
  }, [ms, expired]);
  return expired;
}

// ── Which requests wait here ─────────────────────────────────────────────────

/**
 * Reads which of the conversation's requests wait on the person, from every loaded message (not only the
 * rows on screen, which the list unmounts as they scroll away), with the same queries the cards use. The scan
 * reads keys only; a message's probe draws again only when the message or its place changes, not on every
 * word an agent streams.
 */
export function AskProbes({ messages }: { messages: Message[] }) {
  const asking = useMemo(() => messages.flatMap((m, order) => (mayAsk(m) ? [{ m, order }] : [])), [messages]);
  return (
    <>
      {asking.map(({ m, order }) => (
        <AskProbe key={m.id} message={m} order={order} />
      ))}
    </>
  );
}

const AskProbe = memo(function AskProbe({ message: m, order }: { message: Message; order: number }) {
  const meId = useMeId();
  const approvalId = approvalIdOf(m.meta);
  const question = questionOf(m.meta);
  const secret = secretRequestOf(m.meta);
  const handoff = browserHandoffOf(m.meta);
  const proposal = agentProposalOf(m.meta);
  const asked: PendingAsk | null =
    question?.status === "open" && questionWaitsOn(question, meId)
      ? { id: question.id, kind: "question", agentId: question.agentId, what: question.text, messageId: m.id, order }
      : null;
  return (
    <>
      {/* An approval expires in a day: an older message's can't wait any more, so it isn't asked for. */}
      {approvalId && approvalMayWait(m.createdAt, Date.now()) ? (
        <ApprovalProbe id={approvalId} messageId={m.id} order={order} />
      ) : null}
      {question ? <Report id={question.id} ask={asked} /> : null}
      {secret ? <SecretProbe request={secret} messageId={m.id} order={order} /> : null}
      {/* The card's own copy says when a request ended (the server keeps it, and live events patch it): only an
          open one is asked about. */}
      {handoff?.status === "pending" ? (
        <HandoffProbe id={handoff.id} fallback={handoff} messageId={m.id} order={order} />
      ) : null}
      {proposal && m.author.id ? (
        <ProposalProbe card={proposal} agentId={m.author.id} messageId={m.id} order={order} />
      ) : null}
    </>
  );
});

/** Puts the request in the store while it waits on the person; takes it out when it doesn't (or unmounts). */
function Report({ id, ask }: { id: string; ask: PendingAsk | null }) {
  const store = useAskStore();
  const key = ask ? `${ask.kind}|${ask.agentId}|${ask.what}|${ask.messageId}|${ask.order}` : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the request's fields
  useEffect(() => {
    if (!store) return;
    if (ask) store.put(ask);
    else store.drop(id);
  }, [store, id, key]);
  useEffect(() => () => store?.drop(id), [store, id]);
  return null;
}

function ApprovalProbe({ id, messageId, order }: { id: string; messageId: string; order: number }) {
  const { t } = useTranslation();
  const orgId = useOrgId();
  const a = useApproval(orgId, id).data;
  const expired = useExpired(a?.expiresAt);
  const ask =
    a && a.status === "pending" && a.canDecide && !expired
      ? { id, kind: "approval" as const, agentId: a.agentId, what: approvalTitleText(t, a), messageId, order }
      : null;
  return <Report id={id} ask={ask} />;
}

function SecretProbe({ request: s, messageId, order }: { request: SecretRequest; messageId: string; order: number }) {
  const { t } = useTranslation();
  const meId = useMeId();
  const dir = useDirectory();
  const expired = useExpired(s.expiresAt);
  const waits = s.status === "pending" && !expired && s.requestedForUserId === meId;
  const agent = dir.anyAgent(s.agentId)?.name ?? t("channel.unknownAgent");
  const what = secretLabel(t, s, agent);
  const ask = waits ? { id: s.id, kind: "secret" as const, agentId: s.agentId, what, messageId, order } : null;
  return <Report id={s.id} ask={ask} />;
}

function HandoffProbe({
  id,
  fallback,
  messageId,
  order,
}: {
  id: string;
  fallback: BrowserHandoff;
  messageId: string;
  order: number;
}) {
  const { orgId, org } = useOrg();
  const meId = useMeId();
  const dir = useDirectory();
  const h = useBrowserHandoff(orgId, id).data ?? fallback;
  const expired = useExpired(h.expiresAt);
  // The same rule as its card (`HandoffCard`): by ids, never by a name that may not have loaded. One who holds the
  // role that answers for it helps as its owner (ADR 0085, addendum of 2026-11-21).
  const agent = dir.agentById.get(h.agentId);
  const owner = ownsIn(dir.memberById, meId, agent) ? meId : agent?.ownerUserId;
  const mine = meId !== null && handoffIsMine(h, meId, owner, org);
  const ask =
    h.status === "pending" && h.kind === "ask" && !expired && mine
      ? {
          id,
          kind: handoffScreen(h) === "desktop" ? ("desktop" as const) : ("browser" as const),
          agentId: h.agentId,
          what: h.instructions,
          messageId,
          order,
        }
      : null;
  return <Report id={id} ask={ask} />;
}

/** An agent's proposal of a new agent: who may create agents decides it until it expires. */
function ProposalProbe({
  card,
  agentId,
  messageId,
  order,
}: {
  card: AgentProposalCard;
  agentId: string;
  messageId: string;
  order: number;
}) {
  const { org } = useOrg();
  const expired = useExpired(card.expiresAt);
  const ask =
    !expired && proposalStatus(card) === "open" && can(org, "create_agents")
      ? { id: messageId, kind: "agent" as const, agentId, what: card.params.draft.name, messageId, order }
      : null;
  return <Report id={messageId} ask={ask} />;
}

// ── What shows ───────────────────────────────────────────────────────────────

/** What the conversation tells the requests' watch about its list. */
export interface AskView {
  /** The view the list fills: the band is measured from its frame in the window. */
  frame: () => Measurable | null;
  /** The band inside that frame, from its top and from its bottom (the header, the composer); null until placed. */
  insets: () => { top: number; bottom: number } | null;
  /** Whether the list draws this message's row now: a card it doesn't draw is out of view. */
  drawn: (messageId: string) => boolean;
}

/**
 * While the list moves, how often its waiting requests are measured at most (ms): each look measures the list's frame
 * and every waiting card in the window, and a scroll asks every frame. A few frames apart, the line above the composer
 * still follows a card leaving the screen as it goes.
 */
const ASK_LOOK_MS = 80;

/**
 * Which waiting requests are out of view, for the line above the composer (the web's rule): a request shows while
 * 40 points of its card do, between the floating header and the composer. A look is asked for on a scroll (one every
 * `ASK_LOOK_MS` at most, and one after the last), on layout and when the list's size changes; it measures only the
 * waiting requests' cards, and the store publishes only when the set changes. Nothing runs while no request waits.
 * Returns the call that asks for a look.
 */
export function useAskWatch(store: AskStore, view: AskView): () => void {
  const viewRef = useRef(view);
  viewRef.current = view;
  const frame = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastLook = useRef(0);
  const look = useRef(0);
  const watch = useCallback(() => {
    if (frame.current !== null || timer.current !== null || !store.hasWaiting()) return;
    const lookNow = () => {
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        lastLook.current = Date.now();
        look.current += 1;
        lookAtAsks(store, viewRef.current, look.current, () => look.current);
      });
    };
    // While the list moves, a look at most every `ASK_LOOK_MS`; the last ask always gets one.
    const wait = lastLook.current + ASK_LOOK_MS - Date.now();
    if (wait <= 0) lookNow();
    else
      timer.current = setTimeout(() => {
        timer.current = null;
        lookNow();
      }, wait);
  }, [store]);
  // A request came, or its card was drawn or went.
  useEffect(() => store.watch(watch), [store, watch]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `view.insets` changes when the band's edges move
  useEffect(() => {
    watch();
  }, [watch, view.insets]);
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  return watch;
}

/** One look at the waiting requests' cards against the list's band; a newer look drops an older one's answers. */
function lookAtAsks(store: AskStore, view: AskView, look: number, latest: () => number) {
  const waiting = store.waiting();
  const insets = view.insets();
  const box = view.frame();
  if (waiting.length === 0 || !insets || !box) return;
  box.measureInWindow((_x, y, _width, height) => {
    if (look !== latest() || !(height > 0)) return;
    const band = { top: y + insets.top, bottom: y + height - insets.bottom };
    const hidden: string[] = [];
    let left = waiting.length;
    const counted = () => {
      left -= 1;
      if (left === 0 && look === latest()) store.setHidden(hidden);
    };
    for (const ask of waiting) {
      const card = store.cardOf(ask.id);
      if (card) {
        card.measureInWindow((_cx, cy, _cw, ch) => {
          if (!cardShows(cy, ch, band)) hidden.push(ask.id);
          counted();
        });
        continue;
      }
      // No card: out of view when the list doesn't draw its row; a row it draws gets its card in a moment.
      if (!view.drawn(ask.messageId)) hidden.push(ask.id);
      counted();
    }
  });
}

// ── The card ─────────────────────────────────────────────────────────────────

export { WaitMark };

export interface AskWell {
  /**
   * The app or thing it goes through: its mark alone, 20 points (no tile inside the card). None where the card's kind
   * already says it: the title and its details then start at the card's edge.
   */
  tile?: ReactNode;
  title: string;
  detail?: string | null;
  /**
   * "Ver o e-mail" / "Ver detalhes" / "Ver a mudança" / "Ver a tela" and what it opens; `open` and `onToggle` when its
   * owner keeps that state (a run of approvals, open still once its card reshapes).
   */
  more?: { label: string; content: ReactNode; open?: boolean; onToggle?: () => void } | null;
}

/**
 * What a request is about, right under its top line (ADR 0273): the action as the card's title and, under it, where it
 * acts, only what the title doesn't already say ("acme/loja").
 */
export interface AskHeading {
  title: string;
  /** Null where there is nothing more to say (the app's own tools go through nothing else). */
  where?: string | null;
  /**
   * The service it goes through, before `where`: its mark alone, `WHERE_MARK` points (no tile, never a plate inside
   * the card); none for the app's own tools.
   */
  mark?: ReactNode;
}

/** A service's mark on a card's line of where it acts: the size of its footnote's letters. */
export const WHERE_MARK = 14;

/** Each kind of request by its icon on the card's top line, quiet (no "waiting for you" mark); Atividade's too. */
export const ASK_ICON: Record<AskKind, IconName> = {
  approval: "shield",
  secret: "key",
  question: "help",
  browser: "globe",
  desktop: "laptop",
  proposal: "pen",
  agent: "agent",
  team: "members",
  firstTask: "target",
  code: "code",
};

/** How a request ended, where its decision was: the card keeps its box, its words and what it is about. */
export interface AskAnswer {
  /** It went through: said in green. */
  done: boolean;
  /** A person refused it: said in red, as every refusal. Neither (canceled, expired): said quietly. */
  refused?: boolean;
  /** How it ended and who did it ("Você respondeu: X", "Aprovado por Ana"); what `markName` wraps reads in bold. */
  words: string;
  /** When it ended: once it has, the card's one time (the message's own leaves the card). */
  time?: string | undefined;
  /** A quiet line under it (when one approved ahead goes out, why it was refused). */
  note?: string | null | undefined;
  /** What can still be done about it (Desfazer, Cancelar): ghost card buttons. */
  actions?: ReactNode;
  /** You approved it just now: the check bursts once in the agent's tones (its color). Never on an old card. */
  celebrate?: string | null | undefined;
}

/**
 * The request card, the same as Atividade's and Conversas' waiting cards (`WaitingCard`): the app's card with its cut
 * corner, the kind on top with its icon and, at its right, who else decides (`waitsFor`: "esperando Ana", "Aguardando
 * um admin"; no "waiting for you" mark: the card itself is the ask). Then
 * the agent's words (`lead`), what will happen drawn small edge to edge (`preview`: an email as it will go, the values
 * it runs with), and the thing it is about on its name line, edge to edge between hairlines (`well`: its mark alone,
 * its title, its details and, with `more`, "Ver …" opening the rest in the preview's place, or under the line with
 * no preview). `body` sits under it (a secret's field); `foot` holds the decision (`AskFoot`); no deadline is drawn on
 * any request (ADR 0273). In a conversation the card tells it where it is (`id`), for the
 * line above the composer.
 *
 * An approval reads in another order (ADR 0273): what it is about first (`heading`: the action as the title, where it
 * acts under it after the service's mark at the text's size, never a tile), the agent's why under it in three lines, its
 * one warning (`notice`), what will change edge to edge (`preview`), "See the whole request ›" (`see`, a screen of its
 * own), then the decision. No deadline: nothing counts down on an approval. Decided (`answer`), a card with a heading
 * keeps what it is about (its title, where it acts, its preview and `see`, so what was decided is still there to
 * read) and drops what asked (the why, the warning, the buttons): one line of how it ended, who did it and when, in
 * that state's color, takes the buttons' place, with no hairline (only what can still be done about it, under it). An approval has no kind line (`headless`):
 * its title says what it asks, so its top line holds only who asks, who else decides and when, and goes away when it
 * would be empty (a DM, the compact look).
 *
 * A message that is only this request carries its one time on the card (`BubbleHeadContext`): while it waits, when it
 * was asked, at the end of its top line, where in bubbles the message's name leads; once it ends, when it ended, on
 * that line (`answer.time`), and the message's time leaves the card. Never both. A card whose every request ended
 * with a time of its own (`ended="dated"`: a card of several) drops the asked time the same way.
 *
 * Decided, any other card stays as it was, and under a hairline a check or an ×, how it ended, who did it and when stand
 * where the decision was. What changes on screen (answered, "Ver …" opened) fades in where it stands; the card's height
 * never animates: in a conversation the list sizes the row, and a frame sliding inside a row it had already resized
 * overlapped the rows under it.
 */
export function AskCard({
  id,
  kind,
  headless = false,
  kindNote,
  agentId,
  asker,
  waitsFor,
  lead,
  heading,
  notice,
  well,
  preview,
  body,
  see,
  foot,
  answer,
  ended: over = false,
}: {
  id: string;
  kind: AskKind;
  /**
   * No kind line over it: its words already say what happened (an applied invite card's "Invitations sent to …") or
   * what it asks (an approval's title). Its top line keeps who asks, who else decides and when, while it has any of
   * them.
   */
  headless?: boolean;
  /** Said after the kind on the top line ("sai da empresa" for a request that leaves the workspace). */
  kindNote?: string | undefined;
  agentId: string;
  /** Another agent than the conversation's own asks here (work handed to it): "Atlas asks you". */
  asker?: string;
  waitsFor: "you" | (string & {}) | null;
  lead: string;
  /**
   * What it is about as the card's head, right after the kind line (an approval's, `AskHeading`); then `lead` is the
   * agent's why under it, three lines at most, and the decision stands under a hairline of its own.
   */
  heading?: AskHeading | null;
  /** One quiet line under the agent's words (an approval's warning: what can't be taken back, what leaves). */
  notice?: ReactNode;
  well?: AskWell | null;
  /** What will happen, drawn small over the name line (an approval's email or values); "Ver …" opens it whole. */
  preview?: ReactNode;
  body?: ReactNode;
  /** "See the whole request ›" over the decision: a screen of its own with the rest, never opened inside the card. */
  see?: { label: string; onPress: () => void } | null;
  foot?: ReactNode;
  /** Decided: said in place of `foot`; `body` is then what stays to read. */
  answer?: AskAnswer | null | undefined;
  /**
   * Decided with nothing to say at the foot (a card of several requests: each says how it ended). `"dated"`: each says
   * when too, so the time it was asked leaves the top line, as a card of one request's does once it ends.
   */
  ended?: boolean | "dated";
}) {
  const ownTop = useCardTop(12);
  const { t } = useTranslation();
  const c = useColors();
  const dir = useRowDirectory();
  const frame = useMessageCardFrame();
  // Under someone else's words in a conversation of bubbles: a bubble of that message (its fill, joined to it, no sky).
  // When the message is only this request, its name leads the card's top line (in bubbles) and its time ends it.
  const part = useBubblePart();
  const cardCorners = useMessageCardCorners();
  const bubbleHead = useBubbleHead();
  const fill = part?.fill ?? c.raised;
  const reduced = useReducedMotion();
  const store = useAskStore();
  const entering = useEntrance(CARD_IN);
  // The asking agent's sky, faint across the card's top: the same card as Atividade's and the home's (`WaitingCard`).
  const sky = agentLook(dir.agentById.get(agentId)).color;
  const slot = useRef<ComponentRef<typeof View>>(null);
  const [openHere, setOpen] = useState(false);
  const open = well?.more?.open ?? openHere;
  const toggle = () => {
    tapHaptic();
    if (well?.more?.onToggle) well.more.onToggle();
    else setOpen((o) => !o);
  };
  const ended = Boolean(over) || Boolean(answer);
  // Only a request still waiting tells the conversation where it is.
  useLayoutEffect(() => {
    const card = slot.current;
    if (!store || !card || ended) return;
    return store.register(id, card);
  }, [store, id, ended]);
  const more = well?.more;
  // The thing it is about, edge to edge: its mark and its title on one line, its details under them across the whole
  // width (from the title's column to the card's edge), then "Ver …" on their edge, never a column beside the words.
  // With no mark, all of it from the card's edge.
  const untiled = well && !well.tile ? styles.untiled : null;
  const line = well ? (
    <>
      <View style={styles.lineTop}>
        {well.tile ? <View style={styles.lineMark}>{well.tile}</View> : null}
        <Text variant="subhead" tone="ink" style={[styles.semibold, styles.grow]}>
          {well.title}
        </Text>
      </View>
      {well.detail ? (
        <Text variant="footnote" tone="faint" style={[styles.lineDetail, untiled]}>
          <Spans inline={parseInline(well.detail)} />
        </Text>
      ) : null}
      {more ? (
        <View style={[styles.lineMore, untiled]}>
          <Text variant="footnote" tone="muted" style={styles.semibold} numberOfLines={1}>
            {more.label}
          </Text>
          <View style={open ? styles.flip : undefined}>
            <Icon name="chev" size={13} color={c.faint} />
          </View>
        </View>
      ) : null}
    </>
  ) : null;
  const opened =
    open && more ? (
      <Animated.View
        entering={reduced ? undefined : PART_IN}
        // In the preview's place it keeps the preview's hairline; under the name line, that line's own is enough.
        style={[styles.edge, styles.exact, preview ? { borderTopColor: c.line } : styles.noTop]}
      >
        {more.content}
      </Animated.View>
    ) : null;
  const kindWords =
    asker && waitsFor === "you" && !ended
      ? t("chat.request.asksYou", { name: asker })
      : askKindWords(t, kind, waitsFor === "you" && !ended);
  // Decided, a card with a heading keeps what it is about and folds away what asked; how it ended (`answer`) takes the
  // buttons' place.
  const folded = Boolean(heading && answer);
  // The message's name (in bubbles) and the time it was asked: the card's one time, until how it ended brings its own
  // (`answer.time`, or each request's on a card of several: `ended="dated"`). An ending with no time of its own keeps
  // it, so a card always says when.
  const who = bubbleHead?.who ?? null;
  const asked = bubbleHead && !(ended && (answer?.time || over === "dated")) ? bubbleHead.time : null;
  const waits = waitsFor && waitsFor !== "you" && !ended ? waitsFor : null;
  return (
    // A plain view the conversation measures (never flattened away), around the card.
    <View ref={slot} collapsable={false} style={ownTop}>
      <Animated.View entering={entering} style={[styles.card, frame.style]}>
        {/* What the card holds when it mounts just shows (a row scrolled back into view, its answer already there);
            what comes later fades in. */}
        <LayoutAnimationConfig skipEntering>
          <View style={[styles.clip, cardCorners]}>
            {part ? null : <Sky color={sky} depth={0.55} fade={0.15} surface="raised" style={styles.sky} />}
            {headless && !who && !asked ? null : (
              // Who asks and what, in one quiet line: the message's name, the kind with its icon (the card's one
              // icon of it; none on a headless card, whose title says it), then at its end when it was asked. When
              // they don't fit one line, the name keeps its own and the rest goes under it, never cut (`headRest`).
              // Who else decides is said where the buttons would be (`waits`, below), not here: beside a long name it
              // went under it on a line of its own, flush right. With nothing to hold (a headless card in a DM or the
              // compact look) there is no line.
              <View style={styles.head}>
                {who ? <View style={styles.who}>{who}</View> : null}
                <View style={styles.headRest}>
                  {headless ? null : (
                    <View style={styles.kind}>
                      <LineIcon variant="cardKind" name={ASK_ICON[kind]} size={13} color={c.muted} />
                      <Text variant="cardKind" style={styles.shrink}>
                        {kindNote ? `${kindWords} · ${kindNote}` : kindWords}
                      </Text>
                    </View>
                  )}
                  {asked ? (
                    <View style={styles.headEnd}>
                      <Text variant="footnote" tone="faint" numberOfLines={1} style={styles.asked}>
                        {asked}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            )}
            {heading ? (
              <View style={styles.heading}>
                <Text variant="cardTitle">{heading.title}</Text>
                {heading.where ? <WhereLine where={heading.where} mark={heading.mark} /> : null}
              </View>
            ) : null}
            {lead ? (
              heading ? (
                // Under a heading, the agent's why: three lines at most, the rest is on the request's screen.
                <Text variant="small" tone="ink2" numberOfLines={3}>
                  <Spans inline={parseInline(lead)} />
                </Text>
              ) : (
                <Text variant={well ? "small" : "cardTitle"} tone="ink">
                  <Spans inline={parseInline(lead)} />
                </Text>
              )
            ) : null}
            {notice && !ended ? notice : null}
            {/* With a preview, "Ver …" opens the whole in its place; without one, under the name line. */}
            {preview && !open ? (
              <View style={[styles.edge, styles.preview, { borderTopColor: c.line }]}>
                {preview}
                <LinearGradient pointerEvents="none" colors={[withOpacity(fill, 0), fill]} style={styles.fade} />
              </View>
            ) : null}
            {preview ? opened : null}
            {line ? (
              more ? (
                <Pressable
                  onPress={toggle}
                  accessibilityRole="button"
                  accessibilityHint={more.label}
                  accessibilityState={{ expanded: open }}
                  style={({ pressed }) => [
                    styles.edge,
                    styles.line,
                    { borderColor: c.line },
                    pressed && styles.pressed,
                  ]}
                >
                  {line}
                </Pressable>
              ) : (
                <View style={[styles.edge, styles.line, { borderColor: c.line }]}>{line}</View>
              )
            ) : null}
            {preview ? null : opened}
            {body ? <View style={styles.body}>{body}</View> : null}
            {see ? (
              <Pressable
                onPress={see.onPress}
                accessibilityRole="button"
                // An 18-point line: the slop gives it the 44 a finger needs.
                hitSlop={SEE_SLOP}
                style={({ pressed }) => [styles.seeLine, pressed && styles.pressed]}
              >
                <Text variant="footnote" tone="muted" style={styles.semibold} numberOfLines={1}>
                  {see.label}
                </Text>
                <Icon name="right" size={13} color={c.faint} />
              </Pressable>
            ) : null}
            {answer && folded ? (
              // Folded: how it ended, who did it and when on one line in its state's color, where the buttons were.
              <Animated.View entering={reduced ? undefined : ANSWER_IN}>
                <AskResult answer={answer} />
              </Animated.View>
            ) : answer ? (
              <Animated.View
                entering={reduced ? undefined : ANSWER_IN}
                // Under the name line its hairline is enough: no second one.
                style={[styles.edge, styles.answer, { borderTopColor: c.line }, line && !body ? styles.noTop : null]}
              >
                <View style={styles.answerRow}>
                  <View style={styles.answerMark}>
                    {answer.done && answer.celebrate ? (
                      <SparkCheck size={14} color={c.ok} tone={answer.celebrate} />
                    ) : (
                      <Icon name={answer.done ? "check" : "x"} size={14} color={answer.done ? c.ok : c.faint} />
                    )}
                  </View>
                  <Text variant="footnote" style={[styles.grow, { color: c.ink2 }]}>
                    {pillWords(answer.words, c.ink)}
                  </Text>
                  {answer.time ? (
                    <Text variant="caption" tone="faint" numberOfLines={1} style={styles.answerTime}>
                      {answer.time}
                    </Text>
                  ) : null}
                </View>
                {answer.note ? (
                  <Text variant="caption" tone="faint" style={styles.answerNote}>
                    {answer.note}
                  </Text>
                ) : null}
                {answer.actions ? <View style={styles.answerActs}>{answer.actions}</View> : null}
              </Animated.View>
            ) : waits && !foot ? (
              // Someone else decides: who, where the buttons would be, at the card's left as the rest of its words.
              <Text variant="footnote" tone="muted" numberOfLines={2}>
                {capitalize(waits)}
              </Text>
            ) : ended || (!foot && (heading || kind === "approval")) ? null : (
              // The decision right under what it decides: the buttons stand apart on their own, no hairline over them.
              // With nothing to decide here, an approval's card (and a card with a heading) keeps no slot: an empty
              // one would still take the card's gap. Every other card keeps it, its foot's spacing set with it.
              <Animated.View exiting={reduced ? undefined : FADE_OUT} style={styles.footSlot}>
                {foot}
              </Animated.View>
            )}
          </View>
        </LayoutAnimationConfig>
      </Animated.View>
    </View>
  );
}

/**
 * Where a request acts, under its title (`AskHeading.where`): the service's mark at the text's size on the words' first
 * line, also when they wrap, then the place in words. The card of one request and each request on a card of several
 * draw it the same way.
 */
export function WhereLine({ where, mark }: { where: string; mark?: ReactNode }) {
  return (
    <View style={styles.where}>
      {mark ? (
        <LineIcon variant="footnote" size={WHERE_MARK}>
          {mark}
        </LineIcon>
      ) : null}
      <Text variant="footnote" tone="muted" style={styles.shrink}>
        {where}
      </Text>
    </View>
  );
}

/**
 * How a request ended, once decided: a check or an × and its words in that state's color (green when it
 * went through, red when a person refused it, quiet when it was canceled or ran out), then the time it ended when the
 * answer has one; a quiet line under them (the reason, when one approved ahead goes out), then what can still be done
 * about it. The card of one request (`AskCard`) and each request on a card of several say it the same way.
 */
export function AskResult({ answer }: { answer: AskAnswer }) {
  const c = useColors();
  const tone = answer.done ? c.ok : answer.refused ? c.danger : c.muted;
  return (
    <View style={styles.result}>
      <View style={styles.resultLine}>
        {answer.done && answer.celebrate ? (
          <LineIcon variant="footnote" size={RESULT_MARK} mark>
            <SparkCheck size={RESULT_MARK} color={c.ok} tone={answer.celebrate} />
          </LineIcon>
        ) : (
          <LineIcon variant="footnote" name={answer.done ? "check" : "x"} size={RESULT_MARK} color={tone} />
        )}
        <Text variant="footnote" style={[styles.shrink, { color: tone }]}>
          {pillWords(answer.time ? `${answer.words} · ${answer.time}` : answer.words, tone)}
        </Text>
      </View>
      {answer.note ? (
        <Text variant="caption" tone="faint" style={styles.resultUnder}>
          {answer.note}
        </Text>
      ) : null}
      {answer.actions ? <View style={[styles.answerActs, styles.resultUnder]}>{answer.actions}</View> : null}
    </View>
  );
}

/**
 * A card that says one thing and offers its way out, with no request behind it (the web's `RequestNote`): the request
 * card's surface under the agent's sky, a title with its detail behind the ⓘ beside it, one sentence, and its buttons
 * (`AskFoot`).
 */
export function AskNote({
  agentId,
  title,
  hint,
  text,
  foot,
}: {
  agentId: string;
  title: string;
  /** Behind the ⓘ beside the title: plain sentences only. */
  hint?: string;
  /** The one sentence. */
  text?: string;
  foot?: ReactNode;
}) {
  const ownTop = useCardTop(12);
  const { t } = useTranslation();
  const dir = useRowDirectory();
  const frame = useMessageCardFrame();
  const part = useBubblePart();
  const cardCorners = useMessageCardCorners();
  const entering = useEntrance(CARD_IN);
  const heading = <Text variant="cardTitle">{title}</Text>;
  return (
    <View style={ownTop}>
      <Animated.View entering={entering} style={[styles.card, frame.style]}>
        <View style={[styles.clip, cardCorners]}>
          {part ? null : (
            <Sky
              color={agentLook(dir.agentById.get(agentId)).color}
              depth={0.55}
              fade={0.15}
              surface="raised"
              style={styles.sky}
            />
          )}
          {hint ? (
            <InfoHint name={t("common.about", { label: title })} text={hint} variant="body">
              {heading}
            </InfoHint>
          ) : (
            heading
          )}
          {text ? (
            <Text variant="subhead" tone="ink2">
              {text}
            </Text>
          ) : null}
          {foot}
        </View>
      </Animated.View>
    </View>
  );
}

/** The card's decision, under what it asks: its buttons (and a hint under them). */
export function AskFoot({ children }: { children?: ReactNode }) {
  return <View style={styles.foot}>{children}</View>;
}

/**
 * The decision: the main action wide (dark) and the other beside it, or under it when both don't fit their words
 * (a narrow phone, a larger text size): each keeps a least width that grows with the text, and the row wraps.
 */
export function AskButtons({ primary, secondary }: { primary: ReactNode; secondary?: ReactNode }) {
  const { fontScale } = useWindowDimensions();
  const scale = Math.min(2, Math.max(1, fontScale));
  return (
    <View style={styles.buttons}>
      <View style={[styles.primary, { flexBasis: 128 * scale }]}>{primary}</View>
      {secondary ? <View style={[styles.secondary, { flexBasis: 96 * scale }]}>{secondary}</View> : null}
    </View>
  );
}

/**
 * A decided request: no card, one pill (`EventPill`) in the conversation where the message's text starts, as every
 * automatic event: a check in green when it went through, an × when it didn't, its words (what `markName` wraps in
 * bold) and `time`, when it was decided. `more` is an action ("See details", with a chevron) that opens the rest under
 * the pill; `actions` go before it (a request approved ahead still to run: "Cancel").
 */
export function AskDone({
  done,
  words,
  time,
  more,
  actions,
  celebrate,
}: {
  done: boolean;
  words: string;
  time?: string;
  /**
   * You approved it just now: the check bursts once in the agent's tones (its color), the decision's weight. Never on
   * an old pill scrolling in.
   */
  celebrate?: string | null;
  /** `card`: what opens is a card of its own (the request as it was), drawn without the text's rule beside it. */
  more?: { label: string; content: ReactNode; card?: boolean } | null;
  actions?: ReactNode;
}) {
  const ownTop = useOwnTop(8);
  const c = useColors();
  const reduced = useReducedMotion();
  const entering = useEntrance(PILL_IN);
  const [open, setOpen] = useState(false);
  return (
    <Animated.View entering={entering} style={[styles.done, ownTop]}>
      <EventPill
        mark={done && celebrate ? <SparkCheck size={14} color={c.ok} tone={celebrate} /> : done ? "check" : "x"}
        markColor={done ? c.ok : c.faint}
        time={time}
        actions={[
          actions,
          more ? (
            <EventPillAction key="more" label={more.label} expanded={open} onPress={() => setOpen((o) => !o)} />
          ) : null,
        ]}
        below={
          more && open ? (
            <Animated.View entering={reduced ? undefined : PART_IN}>
              {more.card ? more.content : <EventPillText>{more.content}</EventPillText>}
            </Animated.View>
          ) : null
        }
      >
        {pillWords(words, c.ink2)}
      </EventPill>
    </Animated.View>
  );
}

/**
 * A request still waiting for someone, as one pill like the decided ones (`AskDone`), never a card: its sentence in
 * ink. Waiting for the viewer (`forMe`), the breathing square as its mark and what it asks for as an
 * `EventPillAction primary` ("Connect", "Continue now"), the other actions plain; for someone else, `mark` quiet and no
 * main action. What the sentence leaves out (the agent's why, an address, a command, who may press) goes `below`, in
 * `EventPillText`.
 */
export function AskWaiting({
  forMe,
  mark,
  words,
  actions,
  below,
}: {
  forMe: boolean;
  /** The quiet icon while it waits for someone else ("pause", "shield"). */
  mark: IconName;
  words: string;
  actions?: ReactNode;
  below?: ReactNode;
}) {
  const ownTop = useOwnTop(8);
  const c = useColors();
  const entering = useEntrance(PILL_IN);
  return (
    <Animated.View entering={entering} style={[styles.done, ownTop]}>
      <EventPill
        waiting
        mark={
          forMe ? (
            <View style={styles.waitMark}>
              <WaitMark />
            </View>
          ) : (
            mark
          )
        }
        actions={actions}
        below={below}
      >
        {pillWords(words, c.ink)}
      </EventPill>
    </Animated.View>
  );
}

/** A pill's sentence: what `markName` wraps in bold, in `color`. */
function pillWords(words: string, color: string) {
  return markedParts(words).map((p, i) =>
    p.bold ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one sentence, in order
      <RNText key={i} style={[styles.semibold, { color }]}>
        {p.text}
      </RNText>
    ) : (
      p.text
    ),
  );
}

// ── The bar ──────────────────────────────────────────────────────────────────

/**
 * The line above the composer while a request waits out of view: the agent's face, the breathing square, "Ada espera
 * sua aprovação · Enviar e-mail", "+1" when more wait, and Ver, which scrolls to it. While one agent works here, the
 * working line's "Parar" stays at its end: that line is the conversation's last, out of view with it (a row on screen
 * carries its own).
 */
export function AskBar({
  away,
  onSee,
  runs,
  consults,
  canStop,
  onStop,
}: {
  away: AwayAsk;
  onSee: () => void;
  /** The work going on here, as the working line gets it: its stop follows the same rule. */
  runs: LiveRun[];
  consults: LiveConsult[];
  canStop: (run: LiveRun) => boolean;
  onStop: (run: LiveRun) => void;
}) {
  const { t } = useTranslation();
  const dir = useDirectory();
  const { colors: c } = useTheme();
  const reduced = useReducedMotion();
  const { ask, more } = away;
  const agent = dir.agentById.get(ask.agentId);
  const name = agent?.name ?? t("channel.unknownAgent");
  const what = ask.what.replace(/\s+/g, " ").trim();
  // The name is marked to draw in ink; the string's own tags only say where it goes.
  const sentence = t(`ask.bar.${ask.kind}`, {
    name: markName(name),
    what,
    interpolation: { escapeValue: false },
  }).replace(/<\/?b>/g, "");
  const parts = markedParts(sentence);
  const plain = parts.map((p) => p.text).join("");
  const stops = lineStops(
    workingEntries(runs, consults, (id) => dir.agentById.get(id)?.name ?? ""),
    runs,
    canStop,
  );
  // "See" scrolls to the card: no haptic.
  const see = onSee;
  const label = `${plain}. ${t("ask.bar.see")}`;
  // The name in ink, what it waits for in amber: the one state the app colors, "espera você".
  const words = (
    <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={CHROME_MAX_SCALE} style={{ color: c.amber }}>
      {parts.map((p, i) =>
        p.bold ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one sentence, in order
          <RNText key={i} style={[styles.semibold, { color: c.ink }]}>
            {p.text}
          </RNText>
        ) : (
          p.text
        ),
      )}
    </Text>
  );
  const pill = (
    <Animated.View entering={reduced ? undefined : FadeIn.duration(160)} style={styles.pill}>
      <View style={[styles.tok, { backgroundColor: c.bg }]}>
        <AgentFace agentId={ask.agentId} size={18} mode="idle" />
      </View>
      <WaitMark />
      {ANDROID ? (
        <View style={styles.words}>{words}</View>
      ) : (
        <Pressable
          onPress={see}
          accessibilityRole="button"
          accessibilityLabel={label}
          // The 28-point pill: the slop gives its words the 44 a finger needs.
          hitSlop={BAR_SLOP}
          style={({ pressed }) => [styles.words, pressed && styles.pressed]}
        >
          {words}
        </Pressable>
      )}
      {more > 0 ? (
        <Text variant="caption" tone="faint" maxFontSizeMultiplier={CHROME_MAX_SCALE}>
          {t("ask.bar.more", { count: more })}
        </Text>
      ) : null}
      <View style={[styles.sep, { backgroundColor: c.line }]} />
      <SeeWord onSee={see} />
      <LineStop runs={stops} onStop={onStop} />
    </Animated.View>
  );
  return ANDROID ? (
    <BarRow onPress={see} label={label}>
      {pill}
    </BarRow>
  ) : (
    <View style={styles.dock}>{pill}</View>
  );
}

/**
 * "Ver" at the bar's end, underlined. On iOS a press of its own (its slop the 44 a finger needs), which a screen reader
 * skips: the words before it say it. On Android only the word: the whole row opens it (`BarRow`).
 */
function SeeWord({ onSee }: { onSee: () => void }) {
  const { t } = useTranslation();
  const c = useColors();
  const word = (
    <Text
      variant="caption"
      tone="ink"
      maxFontSizeMultiplier={CHROME_MAX_SCALE}
      style={[styles.semibold, styles.see, { textDecorationColor: c.line2 }]}
    >
      {t("ask.bar.see")}
    </Text>
  );
  if (ANDROID) return word;
  return (
    <Pressable
      onPress={onSee}
      accessibilityElementsHidden
      importantForAccessibility="no"
      hitSlop={8}
      style={({ pressed }) => pressed && styles.pressed}
    >
      {word}
    </Pressable>
  );
}

/**
 * Android: the bar as one row a finger's target tall (`TOUCH`, the pill in its middle) that opens what waits, as
 * Material's list item: a touch anywhere on it, the system's ripple across it. A touch outside a view's box never
 * reaches what is inside it there, so the pill's words and "Ver" had only its 28; the pill keeps its own clip inside,
 * and "Parar" stays a button of its own.
 */
function BarRow({ onPress, label, children }: { onPress: () => void; label: string; children: ReactNode }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={rippleOf(c.ripple)}
      style={styles.barRow}
    >
      {children}
    </Pressable>
  );
}

/**
 * What waits on the person in this conversation with its card not loaded (older messages, or one of its threads):
 * how many, in the bar's own pill, and "Ver" opening the oldest (ADR 0172).
 */
export function WaitingHereBar({
  count,
  agentId,
  onSee,
}: {
  count: number;
  /** Who asked the oldest one, when an agent did: its face and color open the pill. */
  agentId: string | null;
  onSee: () => void;
}) {
  const { t } = useTranslation();
  const dir = useDirectory();
  const { colors: c } = useTheme();
  const reduced = useReducedMotion();
  const agent = agentId ? dir.agentById.get(agentId) : undefined;
  const words = t("ask.bar.here", { count });
  const label = `${words}. ${t("ask.bar.see")}`;
  const wordsText = (
    <Text
      variant="caption"
      tone="ink"
      numberOfLines={1}
      maxFontSizeMultiplier={CHROME_MAX_SCALE}
      style={styles.semibold}
    >
      {words}
    </Text>
  );
  const pill = (
    <Animated.View entering={reduced ? undefined : FadeIn.duration(160)} style={styles.pill}>
      {agent ? (
        <View style={[styles.tok, { backgroundColor: c.bg }]}>
          <AgentFace agentId={agent.id} size={18} mode="idle" />
        </View>
      ) : null}
      <WaitMark />
      {ANDROID ? (
        <View style={styles.words}>{wordsText}</View>
      ) : (
        <Pressable
          onPress={onSee}
          accessibilityRole="button"
          accessibilityLabel={label}
          hitSlop={BAR_SLOP}
          style={({ pressed }) => [styles.words, pressed && styles.pressed]}
        >
          {wordsText}
        </Pressable>
      )}
      <SeeWord onSee={onSee} />
    </Animated.View>
  );
  return ANDROID ? (
    <BarRow onPress={onSee} label={label}>
      {pill}
    </BarRow>
  ) : (
    <View style={styles.dock}>{pill}</View>
  );
}

/** The bar's pill is 28 tall: 8 above and below reach the 44-point target (iOS; Android's row is `BarRow`). */
const PILL = 28;
const BAR_SLOP = { top: 8, bottom: 8 };
/** "See the whole request" is an 18-point line: 13 above and below reach the 44-point target. */
const SEE_SLOP = { top: 13, bottom: 13 };
/** A folded card's check or ×, the size of its footnote's letters, and the room between it and the words. */
const RESULT_MARK = 14;
const RESULT_GAP = 6;

const styles = StyleSheet.create({
  // The app's card (`useSurface`) with its cut corner at the top left, as the waiting cards.
  card: { borderRadius: 20, borderTopLeftRadius: 6 },
  clip: {
    borderRadius: 20,
    borderTopLeftRadius: 6,
    overflow: "hidden",
    paddingHorizontal: MESSAGE_CARD_X,
    paddingVertical: 14,
    gap: 8,
  },
  // Across the top, at half strength, under the kind line (as `WaitingCard`).
  sky: { position: "absolute", top: 0, left: 0, right: 0, height: 56, opacity: 0.5 },
  // The top line: the message's name (`BubbleHeadContext`), then the kind and its end (`headRest`). It wraps rather
  // than cut: when the rest doesn't fit beside the name, the name keeps the line and the rest goes under it whole.
  head: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 4, minHeight: 18 },
  // Only a name wider than the whole line ends in "…" (its own `numberOfLines`).
  who: { flexShrink: 1, minWidth: 0 },
  // The kind, and at the end of its line who else decides and when it was asked: the end goes under the kind, still
  // at the line's end, when both don't fit; the kind's words wrap (a large text size) and are never cut.
  headRest: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 8,
    rowGap: 2,
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  // The kind's icon on its words' first line.
  kind: { flexDirection: "row", alignItems: "flex-start", gap: 6, flexShrink: 1, minWidth: 0 },
  headEnd: { flexDirection: "row", alignItems: "center", gap: 8, marginLeft: "auto", flexShrink: 1, minWidth: 0 },
  asked: { flexShrink: 0, fontVariant: ["tabular-nums"] },
  // A request's head: the action, then where it acts right under it, one block.
  heading: { gap: 2 },
  // The service's mark beside where it acts, on the words' first line.
  where: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  // "See the whole request ›": its words and the chevron, as wide as they are.
  seeLine: { flexDirection: "row", alignItems: "center", gap: 3, alignSelf: "flex-start", minHeight: 18 },
  // Semibold on iOS; Material 3's medium (500) on Android, as the working line's names.
  semibold: { fontWeight: weightOn(os, weights.semibold) },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  // Edge to edge across the card (its sides, `MESSAGE_CARD_X`), a hairline above.
  edge: {
    marginHorizontal: -MESSAGE_CARD_X,
    paddingHorizontal: MESSAGE_CARD_X,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  // What will happen, drawn small: as tall as a preview gets, fading at its foot.
  preview: { maxHeight: 152, overflow: "hidden", paddingVertical: 10 },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0, height: 40 },
  // The name line: its mark, its title and details, "Ver …" under them; a hairline under it too, over the decision. The
  // mark stands on the title's line (20 points), not in the middle of a tall detail.
  line: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  lineTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  lineMark: { flexShrink: 0, width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  lineMore: { flexDirection: "row", alignItems: "center", gap: 3, alignSelf: "flex-start", marginLeft: 30, height: 22 },
  // Under the title, on its column (the mark and its gap), to the card's edge.
  lineDetail: { marginLeft: 30, marginTop: 1 },
  // No mark: the details and "See …" from the card's edge, as the title.
  untiled: { marginLeft: 0 },
  // The deadline under the decision, from the card's edge as everything in it: never floating at the other end.
  pressed: { opacity: 0.7 },
  flip: { transform: [{ rotate: "180deg" }] },
  exact: { gap: 10, paddingVertical: 12 },
  noTop: { borderTopWidth: 0 },
  body: { gap: 8 },
  foot: { marginTop: 4, gap: 10 },
  // The foot and its deadline, one part that fades out as the card is decided: the card's own gap between them.
  footSlot: { gap: 8 },
  // Folded, how it ended: its mark on the words' first line, the note and what can still be done under the words.
  result: { gap: 4 },
  resultLine: { flexDirection: "row", alignItems: "flex-start", gap: RESULT_GAP },
  resultUnder: { marginLeft: RESULT_MARK + RESULT_GAP },
  // How it ended, where the decision was: a strip edge to edge under a hairline, its mark on the words' first line.
  answer: { paddingTop: 12, gap: 4 },
  answerRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  answerMark: { width: 14, height: 18, alignItems: "center", justifyContent: "center" },
  answerTime: { flexShrink: 0, lineHeight: 18, fontVariant: ["tabular-nums"] },
  // On the words' column, past the mark and its gap.
  answerNote: { marginLeft: 22 },
  answerActs: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginLeft: 22, marginTop: 4 },
  buttons: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  primary: { flexGrow: 1.5, flexShrink: 1, minWidth: 0 },
  secondary: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  // A decided request: its pill on the conversation itself, from where the message's text starts; the body sets its top.
  done: { alignSelf: "stretch" },
  // The breathing square centered in the pill's 14-point mark.
  waitMark: { width: 14, height: 14, alignItems: "center", justifyContent: "center" },
  // The bar: the working line's shape and width (WorkingLine, the composer's edges), bare as it is, so one replaces
  // the other without moving.
  dock: { paddingBottom: 6 },
  // Android: the pill in the middle of a finger's target, which the row is.
  barRow: { paddingVertical: (TOUCH - PILL) / 2 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: PILL,
    paddingHorizontal: 8,
    borderRadius: 999,
    overflow: "hidden",
  },
  tok: { padding: 1.5, borderRadius: 7 },
  words: { flex: 1, minWidth: 0 },
  sep: { width: StyleSheet.hairlineWidth * 2, height: 16, marginHorizontal: 2 },
  see: { paddingHorizontal: 4, textDecorationLine: "underline" },
});
