import type { Agent, LiveRun } from "@agenteschat/client";
import { sendHelpers, usePostMessage, useSendDm } from "@agenteschat/client";
import { mayAsk, startsDm } from "@agenteschat/client/lib/audience";
import { Button, CloseButton, cx, Popover, Textarea, Tip } from "@agenteschat/ui";
import { type ReactNode, type Ref, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AgentAvatar } from "@/components/AgentAvatar";
import { useOrg } from "../org-context";
import { FullScreenButton, useSayFailed } from "./head";

/**
 * The computer's full screen dock (ADR 0058 §19): a glass bar in its own band under the agent's screen, never over it
 * (the agent's desktop keeps its own dock along its bottom). Whose computer it is (one face, one name, and who else
 * holds it when another person does), then what to do: a message to the agent where it works and the screen's own
 * actions, every one a button with its words; then the ways out, back to the window or closed. In control the
 * hand-back bar's buttons take the middle (`foot`). One row: every control of one height, the small buttons' (32), and
 * one line of words beside the face, so every word in the dock stands on one baseline. Its parts land here through the
 * dialog's head slots (`line`, `acts`, `foot`), so each view says them once, in the window's head or here.
 */
export function ComputerDock({
  agent,
  name,
  mine,
  line,
  kept,
  setActs,
  setFoot,
  run,
  onShrink,
  onClose,
}: {
  agent: Agent;
  /** How the dialog names the agent (its shared place says so). */
  name: string;
  /** This person is in control: the hand-back bar takes the middle, no message to the agent. */
  mine: boolean;
  /** The words after the name: who else holds the computer, or what just failed (the dialog's sub-line). */
  line: ReactNode;
  /** What the agent keeps running there (ADR 0176). */
  kept: ReactNode;
  setActs: Ref<HTMLSpanElement>;
  setFoot: Ref<HTMLDivElement>;
  /** The run at work on the computer, in a conversation this tab listens to: a message to the agent goes there. */
  run: LiveRun | undefined;
  onShrink: () => void;
  /** Absent: the way out is `onShrink` alone (a full screen grown out of a card goes back into it). */
  onClose?: () => void;
}) {
  const { t } = useTranslation();
  const island = useRef<HTMLDivElement>(null);
  return (
    <div className="cmp-dock-band">
      {/* The dark look whatever the app's, as the notice island's: a black island over the screen's dark room. */}
      <div ref={island} className={cx("cmp-dock ac-glass", mine && "is-control")} data-theme="dark">
        <span className="cmp-dock__who">
          <span className="cmp-face cmp-dock__face">
            <AgentAvatar agentId={agent.id} name={agent.name} size="fill" />
          </span>
          <span className="cmp-dock__t">
            <DockName name={name} />
            {line}
          </span>
        </span>
        <div ref={setFoot} className="cmp-dock__foot" />
        <span className="cmp-dock__acts">
          {!mine && <DockMessage agent={agent} run={run} island={island} />}
          {kept}
          <span ref={setActs} className="cmp-acts ac-acts" />
        </span>
        <span className="cmp-dock__out">
          <FullScreenButton full onToggle={onShrink} />
          {onClose && <CloseButton label={t("common.close")} onClick={onClose} />}
        </span>
      </div>
    </div>
  );
}

/**
 * The agent's name, on the dock's one line: cut at its end where the window leaves it no room (a long name, a narrow
 * window), and then whole in its tip, on hover and on the keys' focus.
 */
function DockName({ name }: { name: string }) {
  const ref = useRef<HTMLElement>(null);
  const [cut, setCut] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another name may be cut or not in a box of the same size
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const check = () => setCut(el.scrollWidth > el.clientWidth);
    check();
    const sizes = new ResizeObserver(check);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [name]);
  return (
    <Tip className="cmp-dock__name" tip={cut ? name : null} look="ac-msg__tip" tabIndex={cut ? 0 : undefined}>
      <b ref={ref}>{name}</b>
    </Tip>
  );
}

/**
 * A message to the agent without leaving its screen, as the chat's composer would send it: where it works now (it joins
 * the run, the phone's screen has the same, ADR 0098), else in its DM, for whoever writes there.
 */
function DockMessage({ agent, run, island }: { agent: Agent; run: LiveRun | undefined; island: Island }) {
  const { org } = useOrg();
  if (!mayAsk(org, agent)) return null;
  if (run)
    return <RunMessage key={`${run.channelId}:${run.threadId ?? ""}`} run={run} name={agent.name} island={island} />;
  return startsDm(org, agent) ? <DmMessage agentId={agent.id} name={agent.name} island={island} /> : null;
}

/** The dock itself, which the message's card opens on. */
type Island = RefObject<HTMLDivElement | null>;

function RunMessage({ run, name, island }: { run: LiveRun; name: string; island: Island }) {
  const { t } = useTranslation();
  const { org, me } = useOrg();
  const sayFailed = useSayFailed();
  const post = usePostMessage(org.id, run.channelId, {
    me: { id: me.user.id },
    mentioned: () => [run.agentId],
    onFailed: () => sayFailed(t("browser.live.actionFailed")),
  });
  const { send } = sendHelpers(post);
  return <MessageButton name={name} island={island} onSend={(body) => send(body, run.threadId)} />;
}

function DmMessage({ agentId, name, island }: { agentId: string; name: string; island: Island }) {
  const { t } = useTranslation();
  const { org } = useOrg();
  const sayFailed = useSayFailed();
  const dm = useSendDm(org.id);
  return (
    <MessageButton
      name={name}
      island={island}
      onSend={(body) => dm.mutate({ agentId, body }, { onError: () => sayFailed(t("browser.live.actionFailed")) })}
    />
  );
}

/**
 * A message to the agent behind one button: a field always open in the dock was one more thing to read there. It opens
 * a card on the dock, as wide as it is and on its edges, the screen still in sight, dark as the dock is: its field takes
 * the focus, Enter sends (Shift+Enter a new line) and the card closes, Esc closes it keeping what was written for the
 * next time.
 */
function MessageButton({ name, island, onSend }: { name: string; island: Island; onSend: (body: string) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const label = t("channel.composerDm", { name });
  const body = text.trim();
  const send = () => {
    if (!body) return;
    onSend(body);
    setText("");
    setOpen(false);
  };
  return (
    <Popover
      label={label}
      side="top"
      align="center"
      // On the dock rather than its button: on the island's edges, the room between its own parts (8) apart.
      placeBy={island}
      sideOffset={8}
      theme="dark"
      open={open}
      onOpenChange={setOpen}
      className="cmp-say"
      trigger={
        <Button size="sm" icon="comment">
          {t("rightHand.profile.message")}
        </Button>
      }
    >
      <form
        className="cmp-say__form"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <Textarea
          autoGrow
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send();
          }}
          placeholder={label}
          aria-label={label}
          enterKeyHint="send"
        />
        <div className="cmp-say__acts">
          <Button type="submit" size="sm" variant="primary" disabled={!body}>
            {t("channel.send")}
          </Button>
        </div>
      </form>
    </Popover>
  );
}
