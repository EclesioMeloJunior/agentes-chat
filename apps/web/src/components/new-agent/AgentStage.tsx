import {
  type AgentAppearance,
  type AgentColor,
  gradientOf,
  Icon,
  PixelSky,
  playAgentReaction,
  prefersReducedMotion,
} from "@agenteschat/ui";
import { type CSSProperties, type ReactNode, type RefObject, useEffect, useRef } from "react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { agentCoverGround, agentCoverOptions, facePool } from "@/components/Sky";
import { DAWN_MS, STARS } from "./SetupBand";

/** One thing it works with, on its badge: its AI or an app, by its mark. */
export interface StageSlot {
  key: string;
  icon: ReactNode;
}

/**
 * The new agent on its stage (ADR 0164, addendum of 2026-12-13), beside every step of "Criar agente": its sky the
 * column's height, the agent in the middle standing on its shadow, what it says in a bubble over it and its badge under
 * it (its name, its role and @, then the marks of its AI and its apps). While nothing here can think it is night, the
 * agent asleep and its words a dream, as its chat's band shows it; an AI connected meanwhile brings the dawn. Only a
 * picture of what the step's fields say (hidden from screen readers): what changes it is beside it, and `children`
 * (the look's buttons) sits outside the picture.
 */
export function AgentStage({
  look,
  name,
  hello,
  said,
  role,
  handle,
  thinks,
  ready,
  ai,
  apps,
  kit = true,
  trying = false,
  sayKey,
  who = sayKey,
  refs,
  reactionKey,
  children,
}: {
  look: Required<AgentAppearance>;
  /** Its name, or what the face is called before it has one. */
  name: string;
  /** The bubble's first line ("Oi, eu sou a Iris"). */
  hello: ReactNode;
  /** What it does, in its own voice. */
  said: string;
  role: string;
  /** Its @ in the chat, without the @; empty before it has a name. */
  handle: string;
  /** Something here can think for it: day, awake. */
  thinks: boolean;
  /** What says whether it can think has loaded: a change after this one just happened (the dawn). */
  ready: boolean;
  /** Its AI's mark; null shows the empty slot it waits to fill. */
  ai: ReactNode | null;
  apps: readonly StageSlot[];
  /** Its badge shows what it works with (its AI and apps); another agent on the stage shows only who it is. */
  kit?: boolean;
  /** Its look being tried on: no bubble, the agent larger. */
  trying?: boolean;
  /** Another agent on the stage, or another thing said: its bubble comes in again. */
  sayKey: string;
  /** Another agent on the stage: its plate comes in again (the bubble's key unless it says several things). */
  who?: string;
  /** Its sky, its face (the hop from a row, the flight to the sidebar, its gaze) and its bubble. */
  refs: {
    cover: RefObject<HTMLDivElement | null>;
    hero: RefObject<HTMLSpanElement | null>;
    bubble: RefObject<HTMLDivElement | null>;
  };
  reactionKey: string;
  children?: ReactNode;
}) {
  const plate = useRef<HTMLDivElement>(null);
  const acts = useRef<HTMLSpanElement>(null);
  const color = look.color as AgentColor;
  // Night while nothing can think; a dawn when it starts to while the stage is in sight (never one as it opens).
  const seen = useRef<boolean | null>(null);
  const dawnAt = useRef<number | null>(null);
  if (ready && seen.current === null) seen.current = thinks;
  if (seen.current === false && thinks && dawnAt.current === null) dawnAt.current = performance.now();
  // Once it starts to think (the dawn), its hop.
  useEffect(() => {
    if (dawnAt.current !== null && thinks && !prefersReducedMotion()) {
      const timer = setTimeout(() => playAgentReaction(reactionKey, "up"), DAWN_MS / 2);
      return () => clearTimeout(timer);
    }
  }, [reactionKey, thinks]);
  const night = () => {
    if (!thinks) return 1;
    if (dawnAt.current === null || prefersReducedMotion()) return 0;
    return Math.max(0, 1 - (performance.now() - dawnAt.current) / DAWN_MS);
  };
  const { cover, hero, bubble } = refs;
  return (
    <div
      className="nac-stage"
      ref={cover}
      data-night={!thinks || undefined}
      data-trying={trying || undefined}
      // Its badge's band is its color, as its face is.
      style={{ "--nac-tone": gradientOf(color)[1] } as CSSProperties}
    >
      <PixelSky
        options={agentCoverOptions(color, {
          stage: true,
          night,
          // It sits on the dialog's well, as the cards beside it.
          surface: "--card-well",
          // Its faint pixel agents stay off the face, the words and the buttons.
          clear: () => [hero.current, bubble.current, plate.current, acts.current],
          pool: facePool(cover, () => [hero.current]),
        })}
      />
      <span className="nac-stage__stars" aria-hidden="true">
        {STARS.map((s) => (
          <i
            key={`${s.left}-${s.top}`}
            style={{ left: `${s.left}%`, top: `${s.top}%`, animationDelay: `${s.delay}s` }}
          />
        ))}
      </span>
      <div className="nac-stage__scene" aria-hidden="true">
        {/* The bubble and the badge are siblings, so their keys differ: with one key for both, React loses one of
            them when the stage changes and leaves it behind there. */}
        {!trying && (
          <div className="nac-stage__bubble" ref={bubble} key={`say:${sayKey}`}>
            <p className="nac-stage__hi">{hello}</p>
            {said && <p className="nac-stage__said">{said}</p>}
          </div>
        )}
        <span className="nac-stage__hero" ref={hero}>
          {/* Before the face, so the face is drawn over it. */}
          <span className="nac-stage__shadow" />
          <span className="nac-stage__bob">
            <AgentAvatar
              appearance={look}
              name={name}
              size="xl"
              framed={false}
              // Its night is dark in either theme.
              ground={thinks ? agentCoverGround(color) : "dark"}
              state={thinks ? undefined : "sleeping"}
              reactionKey={reactionKey}
            />
          </span>
        </span>
        <div className="nac-stage__plate" ref={plate} key={`who:${who}`}>
          <b className="nac-stage__name">{name}</b>
          {(role || handle) && (
            <span className="nac-stage__role">
              {role}
              {role && handle && " · "}
              {handle && `@${handle}`}
            </span>
          )}
          {kit && (
            <span className="nac-stage__kit">
              {/* Its AI's mark lands when an AI comes, in the empty place it waited in. */}
              <span
                key={ai === null ? "waiting" : "ai"}
                className="nac-stage__slot"
                data-empty={ai === null || undefined}
              >
                {ai ?? <Icon name="bolt" size={16} />}
              </span>
              {/* Each mark lands on the plate as it comes, one after another as the plate does. */}
              {apps.map((a, i) => (
                <span key={a.key} className="nac-stage__slot" style={{ "--nac-slot": i + 1 } as CSSProperties}>
                  {a.icon}
                </span>
              ))}
            </span>
          )}
        </div>
      </div>
      {children && (
        <span className="nac-stage__acts" ref={acts}>
          {children}
        </span>
      )}
    </div>
  );
}
