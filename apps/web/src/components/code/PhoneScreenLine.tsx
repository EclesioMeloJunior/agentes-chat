import {
  type ArtifactCapture,
  type ArtifactRef,
  captureOf,
  codeKeys,
  type LiveRun,
  type LiveWork,
  type PhoneTrailStep,
  phoneTrailOf,
  useApi,
} from "@agenteschat/client";
import { Icon, ToolLink } from "@agenteschat/ui";
import { useQuery } from "@tanstack/react-query";
import { useContext, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ScreenLine, ScreenPanelContext, type SessionPanel } from "@/components/browser/screen-panel";
import { useDevices } from "@/components/devices/queries";
import { useOrg } from "@/components/org-context";

/*
 * What a code session's conversation says of its phones (ADR 0215 §18): the agent's work on a phone and what it
 * recorded there, each as one line of the tools block (`ToolLink`, the browser's and desktop's `ScreenLine`) that
 * leads to the session's panel. Outside a session's page (no `ScreenPanelContext`) none of them draws anything.
 */

type PhoneCall = Extract<LiveWork, { kind: "call" }>;

/** A call of a phone tool (`phone_launch`, …), also with a computer brain's bridge prefix (`mcp__agentes__…`). */
const isPhoneCall = (w: LiveWork): w is PhoneCall =>
  w.kind === "call" && w.tool.replace(/^mcp__agentes__/, "").startsWith("phone_");

/** A run's newest call to a phone: the one its line speaks of. */
const lastPhoneCall = (run: Pick<LiveRun, "work">) => run.work?.findLast(isPhoneCall);

/**
 * A run at work has a phone's line to show: its newest call to a phone still runs, or reached its phone. In a session
 * its row draws for it, as it does for its browser's line; a call refused before any phone leads nowhere.
 */
export function showsPhoneLine(run: Pick<LiveRun, "work">): boolean {
  const call = lastPhoneCall(run);
  return call !== undefined && (call.running || Boolean(call.phoneId));
}

/** A phone's recording or screenshot an agent took, not deleted: in a session, a line that opens it, not a card. */
export const isPhoneCapture = (ref: ArtifactRef) => !ref.deleted && captureOf(ref) !== null;

/** The workspace's phones' names by id, from its devices list (as the device pages read it). */
function usePhoneNames(): Map<string, string> {
  const { org } = useOrg();
  const devices = useDevices(org.id).data?.devices;
  return useMemo(() => new Map(devices?.flatMap((d) => d.phones.map((p) => [p.id, p.name] as const))), [devices]);
}

/**
 * The phones of the session whose conversation this is, in the order they joined it: from what the session's page has
 * read already (its list and the session itself), listened to without fetching.
 */
function useSessionPhones(channelId: string): string[] {
  const api = useApi();
  const { org } = useOrg();
  const list = useQuery({ queryKey: codeKeys.list(org.id), queryFn: () => api.code.list(org.id), enabled: false });
  const sessionId = list.data?.find((s) => s.channelId === channelId)?.id ?? "";
  const session = useQuery({
    queryKey: codeKeys.one(org.id, sessionId),
    queryFn: () => api.code.get(org.id, sessionId),
    enabled: false,
  });
  return useMemo(() => (session.data?.devices ?? []).map((d) => d.phoneId), [session.data]);
}

/**
 * The phone a call asks for, as the agent's phone tools pick it: by its id or its name (any case, else the one name
 * that starts with it), among the session's phones first, then the workspace's; asking for none, the session's only
 * one.
 */
function askedPhone(asked: string | null, inSession: string[], names: Map<string, string>): string | undefined {
  const wanted = asked?.trim() ?? "";
  if (!wanted) return inSession.length === 1 ? inSession[0] : undefined;
  const said = wanted.toLowerCase();
  const nameOf = (id: string) => names.get(id)?.trim().toLowerCase() ?? "";
  const among = (ids: string[]) => {
    const exact = ids.filter((id) => id === wanted || nameOf(id) === said);
    const found = exact.length > 0 ? exact : ids.filter((id) => nameOf(id).startsWith(said));
    return found.length === 1 ? found[0] : undefined;
  };
  return among(inSession) ?? among([...names.keys()]);
}

/**
 * The phones each run brought into view, by session panel: a run's row drawn again (it failed, it moved, it went back
 * to a phone it had left) never brings back a phone the person folded since.
 */
const revealed = new WeakMap<SessionPanel, Set<string>>();

/**
 * On an agent's live row: its run's newest call to a phone, as the line that says so ("Testing on Pixel" while the call
 * runs, "Tested on Pixel" after) and leads to that phone on the session's Screen, which turns to each phone once per
 * run as the run reaches it.
 */
export function RunPhoneLine({ run }: { run: LiveRun }) {
  const panel = useContext(ScreenPanelContext);
  const call = panel ? lastPhoneCall(run) : undefined;
  return panel && call ? <RunPhone run={run} call={call} panel={panel} /> : null;
}

function RunPhone({ run, call, panel }: { run: LiveRun; call: PhoneCall; panel: SessionPanel }) {
  const { t } = useTranslation();
  const names = usePhoneNames();
  const inSession = useSessionPhones(run.channelId);
  // The phone its end names; while it runs, the one it asked for.
  const phoneId = call.phoneId ?? (call.running ? askedPhone(call.detail, inSession, names) : undefined);
  const runId = run.runId;
  useEffect(() => {
    if (!phoneId) return;
    const shown = revealed.get(panel) ?? new Set<string>();
    revealed.set(panel, shown);
    const key = `${runId} ${phoneId}`;
    if (shown.has(key)) return;
    shown.add(key);
    panel.showPhone(phoneId);
  }, [phoneId, panel, runId]);
  // Its name in the workspace, else the one the agent called it by.
  const name = phoneId ? (names.get(phoneId) ?? call.detail) : null;
  if (!phoneId || !name) return null;
  return (
    <ScreenLine
      icon="phone"
      text={t(call.running ? "codeSessions.screenLine.phoneNow" : "codeSessions.screenLine.phone", { phone: name })}
      onShow={() => panel.showPhone(phoneId)}
    />
  );
}

interface UsedPhone {
  phoneId: string;
  /** The name the agent called it by last, for a phone the workspace's devices no longer list. */
  detail: string | null;
}

/** The phones a run's steps reached, in the order it first reached each. A step that names no phone reached none. */
function phonesUsed(steps: PhoneTrailStep[]): UsedPhone[] {
  const used = new Map<string, string | null>();
  for (const s of steps) if (s.phoneId) used.set(s.phoneId, s.detail ?? used.get(s.phoneId) ?? null);
  return [...used].map(([phoneId, detail]) => ({ phoneId, detail }));
}

/**
 * Under an agent's reply, after its browser's and desktop's lines: one line for each phone its run used ("Tested on
 * Pixel"), each leading to that phone on the session's Screen.
 */
export function SavedPhoneLines({ meta }: { meta: unknown }) {
  const panel = useContext(ScreenPanelContext);
  const phones = useMemo(() => (panel ? phonesUsed(phoneTrailOf(meta)) : []), [panel, meta]);
  return panel && phones.length > 0 ? <SavedPhones phones={phones} panel={panel} /> : null;
}

function SavedPhones({ phones, panel }: { phones: UsedPhone[]; panel: SessionPanel }) {
  const { t } = useTranslation();
  const names = usePhoneNames();
  return (
    <>
      {phones.map(({ phoneId, detail }) => {
        const name = names.get(phoneId) ?? detail;
        return name ? (
          <ScreenLine
            key={phoneId}
            icon="phone"
            text={t("codeSessions.screenLine.phone", { phone: name })}
            onShow={() => panel.showPhone(phoneId)}
          />
        ) : null;
      })}
    </>
  );
}

interface PhoneCapture {
  ref: ArtifactRef;
  capture: ArtifactCapture;
}

/**
 * A phone's recordings and screenshots on a message, in place of their file cards: a line each ("Recorded Pixel's
 * screen") that opens it in a tab of the session.
 */
export function PhoneMediaLine({ refs }: { refs: ArtifactRef[] }) {
  const panel = useContext(ScreenPanelContext);
  const captures = refs.flatMap((ref): PhoneCapture[] => {
    const capture = ref.deleted ? null : captureOf(ref);
    return capture ? [{ ref, capture }] : [];
  });
  return panel && captures.length > 0 ? <MediaLines captures={captures} panel={panel} /> : null;
}

function MediaLines({ captures, panel }: { captures: PhoneCapture[]; panel: SessionPanel }) {
  const { t } = useTranslation();
  const names = usePhoneNames();
  return (
    <>
      {captures.map(({ ref, capture }) => {
        const video = capture.kind === "video";
        // Its phone's name in the workspace, else the one it had when it was taken.
        const phone = names.get(capture.phoneId) ?? capture.device;
        return (
          <ToolLink
            key={ref.id}
            logo={
              <span className="tool-logo" aria-hidden="true">
                <Icon name={video ? "video" : "image"} size={14} />
              </span>
            }
            label={t(video ? "codeSessions.media.recorded" : "codeSessions.media.captured", { phone })}
            action={t("codeSessions.media.open")}
            onClick={() => panel.openMedia({ ...ref, capture })}
          />
        );
      })}
    </>
  );
}
