import {
  bestLayer,
  type CallJoinSfu,
  type CallMediaList,
  callMediaOf,
  callRoomOf,
  type LayerSpec,
  openSfu,
  type SfuPeer,
  type SfuSession,
  type SfuState,
  type TrackName,
} from "@agenteschat/client";
import {
  followFloor,
  LINK_EVERY_MS,
  LINK_WARNING_START,
  type LinkReading,
  linkReading,
  linkWarningStep,
  MUTED_SPEECH_START,
  micConstraints,
  mutedSpeechLoud,
  mutedSpeechStep,
  rttOfStats,
  STUCK_READINGS,
  speakingThreshold,
  stuckStep,
} from "@agenteschat/client/lib/call-audio";
import { parseCallIdentity } from "@agenteschat/client/lib/call-card";
import { parseCaption, parseFaceEvent, rmsOfBytes } from "@agenteschat/client/lib/call-faces";
import { activityOf, type CallAgentActivity, marksOf } from "@agenteschat/client/lib/call-room";
import type { CallMember } from "@agenteschat/client/lib/call-store";
import { followLevel } from "@agenteschat/ui/agent/engine";
import type { Cutout } from "./backgrounds";
import type { CameraPreview } from "./camera-preview";
import {
  type CallMedia,
  CallMediaError,
  type CallMediaOptions,
  isMicBlocked,
  savedAudio,
  savedBackground,
  savedCamera,
} from "./media";
import type { NoiseFilter } from "./noise";

/** How often voices' levels are measured (ms). */
const LEVEL_EVERY_MS = 20;
/** Someone stays "speaking" this long after their level (0..1, see `rmsOfBytes`) was over their speaking line. */
const SPEAKING_HOLD_MS = 300;
/** Quarter, half and full size: each viewer gets the layer its tile needs. */
const CAMERA_LAYERS: LayerSpec[] = [
  { rid: "q", scaleResolutionDownBy: 4, maxBitrate: 150_000 },
  { rid: "h", scaleResolutionDownBy: 2, maxBitrate: 500_000 },
  { rid: "f", scaleResolutionDownBy: 1, maxBitrate: 1_500_000 },
];
const SCREEN_LAYERS: LayerSpec[] = [
  { rid: "h", scaleResolutionDownBy: 2, maxBitrate: 800_000 },
  { rid: "f", scaleResolutionDownBy: 1, maxBitrate: 2_500_000 },
];

/** The layer a video element needs: full on the stage, half in the grid, quarter in small tiles. */
const layerFor = (el: HTMLVideoElement) => {
  const width = el.clientWidth || el.getBoundingClientRect().width;
  return width >= 640 ? "f" : width >= 200 || width === 0 ? "h" : "q";
};

/** A voice's level reader: its noise floor sets the level it counts as speaking at (`speakingThreshold`). */
type Meter = { analyser: AnalyserNode; bytes: Uint8Array<ArrayBuffer>; loudAt: number; floor: number };
type View = { el: HTMLVideoElement; layer: "f" | "h" | "q"; show(): void };

/**
 * Joins the call's media through the forwarding unit (`packages/client/src/calls/sfu.ts`): my mic publishes, every
 * other mic plays, cameras and screens only while a tile shows them, faces and captions arrive over core's socket.
 */
export async function connectSfu(join: CallJoinSfu, options: CallMediaOptions): Promise<CallMedia> {
  const { on, identity, callId, refresh } = options;
  let list: CallMediaList = { version: -1, members: [], tracks: [] };
  let session: SfuSession<MediaStreamTrack> | null = null;
  let leaving = false;
  let state: SfuState = { mic: false, camera: false, screen: false, hand: null };
  const local: Partial<Record<TrackName, MediaStreamTrack>> = {};
  const remote = new Map<string, MediaStreamTrack>();
  const audio = new Map<string, HTMLAudioElement>();
  const meters = new Map<string, Meter>();
  const levels = new Map<string, { current: number }>();
  const speaking = new Set<string>();
  const activity = new Map<string, CallAgentActivity>();
  const views = new Map<string, Set<View>>();
  /** "Mute for me": how loud each one plays on this device, kept for a voice that comes back. */
  const volumes = new Map<string, number>();
  let { input, output, noise } = savedAudio();
  /** The newest peer connection, for the round trip. */
  let pc: RTCPeerConnection | null = null;
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext();
  } catch {
    // No level meters in this browser: faces still show Speaking from the agents' activity.
  }

  const keyOf = (who: string, name: TrackName) => `${who}\n${name}`;
  const levelRef = (who: string) => {
    let ref = levels.get(who);
    if (!ref) {
      ref = { current: 0 };
      levels.set(who, ref);
    }
    return ref;
  };

  const members = () => {
    const ids = new Set([identity, ...list.members, ...list.tracks.map((t) => t.identity)]);
    const live = (who: string, name: TrackName) =>
      list.tracks.some((t) => t.identity === who && t.name === name && !t.muted);
    const out: CallMember[] = [];
    for (const who of ids) {
      const parsed = parseCallIdentity(who);
      if (!parsed) continue;
      const mine = who === identity;
      const agent = parsed.kind === "agent";
      const marks = marksOf(list.marks?.[who]);
      out.push({
        identity: who,
        kind: parsed.kind,
        id: parsed.id,
        speaking: speaking.has(who),
        micOn: mine ? state.mic : live(who, "mic"),
        // An agent's camera is drawn here, on unless turned off.
        cameraOn: mine ? state.camera : agent ? marks.camera : live(who, "camera"),
        // An agent shows its computer's live view instead of a track.
        screenOn: mine ? state.screen : agent ? marks.screen : live(who, "screen"),
        scene: agent ? marks.scene : null,
        activity: agent ? (activity.get(who) ?? "listening") : null,
        // The agents' voice time comes from the call itself (`useStageMembers`).
        voice: agent ? "on" : null,
        hand: mine ? (state.hand ?? null) : marks.hand,
        quiet: agent && marks.quiet,
      });
    }
    on.members(out);
  };

  const meter = (who: string, track: MediaStreamTrack) => {
    if (!ctx) return;
    try {
      const source = ctx.createMediaStreamSource(new MediaStream([track]));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      meters.set(who, { analyser, bytes: new Uint8Array(new ArrayBuffer(analyser.fftSize)), loudAt: 0, floor: 1 });
    } catch {
      // No level for this voice: its face still moves on the agent's activity.
    }
  };
  let muted = MUTED_SPEECH_START;
  const ticker = setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const [who, m] of meters) {
      m.analyser.getByteTimeDomainData(m.bytes);
      const ref = levelRef(who);
      ref.current = followLevel(ref.current, rmsOfBytes(m.bytes), LEVEL_EVERY_MS);
      m.floor = followFloor(m.floor, ref.current, LEVEL_EVERY_MS);
      if (who === identity && !state.mic) {
        // My microphone's copy still hears me while I'm muted: talking for a while says so, once until I unmute.
        const step = mutedSpeechStep(muted, mutedSpeechLoud(ref.current, m.floor), now);
        muted = step.next;
        if (step.say) on.mutedSpeech();
      } else {
        if (who === identity) muted = MUTED_SPEECH_START;
        if (ref.current > speakingThreshold(m.floor)) m.loudAt = now;
      }
      const talking = now - m.loudAt < SPEAKING_HOLD_MS;
      if (talking === speaking.has(who)) continue;
      changed = true;
      if (!talking) speaking.delete(who);
      else {
        speaking.add(who);
        if (who === identity) on.speaking();
      }
    }
    if (changed) members();
  }, LEVEL_EVERY_MS);

  // Browsers that refuse to play until the person touches the page: play everything on the next touch or key.
  const unlock = () => {
    for (const el of audio.values()) void el.play().catch(() => {});
    void ctx?.resume().catch(() => {});
  };
  const unlockSoon = () => {
    document.addEventListener("pointerdown", unlock, { once: true });
    document.addEventListener("keydown", unlock, { once: true });
  };
  if (ctx?.state === "suspended") void ctx.resume().catch(unlockSoon);

  const play = (who: string, track: MediaStreamTrack | null) => {
    audio.get(who)?.remove();
    audio.delete(who);
    meters.delete(who);
    if (speaking.delete(who)) members();
    if (!track) return;
    const el = document.createElement("audio");
    el.autoplay = true;
    el.setAttribute("playsinline", "");
    el.hidden = true;
    el.srcObject = new MediaStream([track]);
    el.volume = volumes.get(who) ?? 1;
    if (output) void el.setSinkId?.(output).catch(() => {});
    document.body.append(el);
    audio.set(who, el);
    void el.play().catch(unlockSoon);
    meter(who, track);
  };

  const showAll = () => {
    for (const set of views.values()) for (const v of set) v.show();
  };

  const room = (event: { type: string }) => {
    const next = callMediaOf(event, callId);
    if (next) {
      if (session) session.apply(next);
      else if (next.version > list.version) list = next;
      return;
    }
    for (const e of callRoomOf(event, callId) ?? []) {
      // Faces, captions and activity come from the agents' side only: no one can put words in anyone's mouth.
      if (typeof e?.from !== "string" || parseCallIdentity(e.from)?.kind !== "agent") continue;
      if (e.kind === "face") {
        const face = parseFaceEvent(e.face);
        if (face) on.face(e.from, face);
      } else if (e.kind === "caption") {
        const caption = parseCaption(e.caption);
        if (caption) on.caption(caption);
      } else if (e.kind === "activity" && activity.get(e.from) !== activityOf(e.activity)) {
        activity.set(e.from, activityOf(e.activity));
        members();
      }
    }
  };
  const offEvents = options.events(room);

  const getMic = async (deviceId: string | null) => {
    try {
      // The kept microphone if it is still there, else the system's.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { ...micConstraints(noise), ...(deviceId ? { deviceId } : {}) },
      });
      const track = stream.getAudioTracks()[0];
      if (!track) throw new CallMediaError("mic_blocked");
      return track;
    } catch (error) {
      throw isMicBlocked(error) ? new CallMediaError("mic_blocked") : error;
    }
  };

  /** Strong suppression's filter on my microphone: what goes out instead of it. */
  let filter: NoiseFilter | null = null;
  /** A copy of my microphone that stays on while I'm muted: my own level, and speech while muted, read from it. */
  let micCopy: MediaStreamTrack | null = null;
  type OpenedMic = { raw: MediaStreamTrack; filter: NoiseFilter | null; fellBack: boolean };
  /**
   * My microphone, ready to go out. A kept one that is gone or won't start gives the system's (`fellBack`), never
   * none; strong suppression that can't start here drops to standard for good and says so (`noiseFellBack`).
   */
  const openMic = async (): Promise<OpenedMic> => {
    let raw: MediaStreamTrack;
    let fellBack = false;
    try {
      raw = await getMic(input);
    } catch (error) {
      if (!input || error instanceof CallMediaError) throw error;
      raw = await getMic(null);
      fellBack = true;
    }
    let f: NoiseFilter | null = null;
    if (noise === "strong") {
      f = await import("./noise").then((n) => n.startNoiseFilter(raw)).catch(() => null);
      if (!f) {
        noise = "standard";
        on.noiseFellBack();
      }
    }
    return { raw, filter: f, fellBack };
  };
  const takeMic = (m: OpenedMic) => {
    local.mic = m.raw;
    filter = m.filter;
    micCopy = m.raw.clone();
    micCopy.enabled = true;
    meter(identity, micCopy);
    // Unplugged (or taken by the system): the call moves to another microphone by itself.
    m.raw.addEventListener("ended", () => {
      if (local.mic === m.raw) void moveMic().catch(micLost);
    });
  };
  const dropMic = (raw: MediaStreamTrack | undefined, f: NoiseFilter | null, copy: MediaStreamTrack | null) => {
    raw?.stop();
    f?.stop();
    copy?.stop();
  };
  // Asked from the Join click, so the browser's prompt and its "may play sound" both come with it.
  const firstMic = await openMic().catch(() => undefined);

  let background = savedBackground();
  /** My last camera choice: a camera still starting (its cut-out loading) that I turned off meanwhile never goes out. */
  let cameraWanted = false;
  /** The background's cut-out on my live camera; it goes with the camera's track and comes back with the next one. */
  let cutout: Cutout | null = null;
  /** What my camera sends and my own tile shows. */
  const camera = () => cutout?.track ?? local.camera;
  const dropCutout = () => {
    const c = cutout;
    cutout = null;
    void c?.stop().catch(() => {});
  };
  const cutoutFor = async (raw: MediaStreamTrack) => {
    if (background.kind === "off") return null;
    const { startCutout } = await import("./backgrounds");
    return startCutout(raw, background);
  };

  /** What stops with the call besides the above (the link's sampler, the device watch). */
  const stops: (() => void)[] = [];
  const cleanup = () => {
    clearInterval(ticker);
    for (const stop of stops) stop();
    filter?.stop();
    micCopy?.stop();
    dropCutout();
    offEvents();
    document.removeEventListener("pointerdown", unlock);
    document.removeEventListener("keydown", unlock);
    for (const t of Object.values(local)) t?.stop();
    for (const el of audio.values()) el.remove();
    audio.clear();
    meters.clear();
    void ctx?.close().catch(() => {});
  };

  try {
    const pending = list;
    session = await openSfu<MediaStreamTrack>(
      {
        media: options.media,
        createPeer: (iceServers) => {
          pc = new RTCPeerConnection({ iceServers });
          return pc as unknown as SfuPeer<MediaStreamTrack>;
        },
        iceServers: join.iceServers,
        expiresAt: join.expiresAt,
        ...(refresh ? { refresh: () => freshIce(refresh) } : {}),
        identity,
      },
      { mic: firstMic ? (firstMic.filter?.track ?? firstMic.raw) : null },
    );
    if (pending.version >= 0) session.apply(pending);
  } catch {
    if (firstMic) dropMic(firstMic.raw, firstMic.filter, null);
    cleanup();
    throw new CallMediaError("connect");
  }
  const s = session;
  list = s.list;
  if (firstMic) {
    state.mic = true;
    takeMic(firstMic);
  }

  /**
   * My microphone opened again (another device picked, one unplugged, the suppression changed) and swapped into the
   * call in place, with no new offer: the old one stops only once the new one goes out.
   */
  let moving: Promise<OpenedMic> | null = null;
  const moveMic = async (): Promise<OpenedMic | null> => {
    const old = local.mic;
    if (!old) return null;
    if (moving) return moving;
    const run = (async () => {
      const oldFilter = filter;
      const oldCopy = micCopy;
      const next = await openMic();
      next.raw.enabled = old.enabled;
      try {
        await s.replace("mic", next.filter?.track ?? next.raw);
      } catch (error) {
        dropMic(next.raw, next.filter, null);
        throw error;
      }
      takeMic(next);
      dropMic(old, oldFilter, oldCopy);
      return next;
    })();
    moving = run;
    try {
      return await run;
    } finally {
      moving = null;
    }
  };
  /** No microphone at all any more: off, as if muted, until the person turns it on again. */
  const micLost = () => {
    // The dead track stays sent, silent, until a microphone opens again: whatever reopens it starts muted.
    if (local.mic) local.mic.enabled = false;
    sendState({ mic: false });
    on.micOff();
  };
  /**
   * A device plugged in or out: a microphone that is gone moves to the system's, and on the system's default the call
   * follows it to the new default (a headset plugged in), as call apps do.
   */
  const onDevices = () => {
    const mic = local.mic;
    if (!mic) return;
    void navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((all) => {
        const mine = mic.getSettings?.() ?? {};
        const inputs = all.filter((d) => d.kind === "audioinput");
        const gone = !!mine.deviceId && !inputs.some((d) => d.deviceId === mine.deviceId);
        const fallback = inputs.find((d) => d.deviceId === "default");
        const moved = !input && !!fallback?.groupId && !!mine.groupId && fallback.groupId !== mine.groupId;
        if (local.mic !== mic) return;
        // Lost before (unplugged, nothing to move to): the same device plugged back keeps its id, so only this tells.
        if (mic.readyState === "ended") return moveMic().catch(() => {});
        if (gone) return moveMic().catch(micLost);
        // Still working where it is: a move that fails keeps it.
        if (moved) return moveMic().catch(() => {});
      })
      .catch(() => {});
  };
  navigator.mediaDevices?.addEventListener?.("devicechange", onDevices);
  stops.push(() => navigator.mediaDevices?.removeEventListener?.("devicechange", onDevices));

  /**
   * The connection read every couple of seconds: a lasting bad link warns (`link`), my camera that sends nothing says
   * so to me, and someone's camera that stopped bringing frames is asked for again once.
   */
  let reading: LinkReading | null = null;
  let readFrom: RTCPeerConnection | null = null;
  let warning = LINK_WARNING_START;
  let sentStuck: Record<string, number> = {};
  let seenStuck: Record<string, number> = {};
  const askedAgain = new Set<string>();
  let told = { poor: false, cameraStuck: false };
  const sample = async () => {
    const peer = pc;
    const report = await peer?.getStats().catch(() => null);
    if (!peer || !report || leaving) return;
    if (peer !== readFrom) {
      // A rebuilt connection counts from zero.
      readFrom = peer;
      reading = null;
      sentStuck = {};
      seenStuck = {};
    }
    const next = linkReading(report.values() as Iterable<Record<string, unknown>>);
    warning = linkWarningStep(warning, reading, next);
    sentStuck = stuckStep(sentStuck, reading, next, "sent");
    seenStuck = stuckStep(seenStuck, reading, next, "decoded");
    reading = next;
    const cam = state.camera ? camera() : undefined;
    const cameraStuck = !!cam && (sentStuck[cam.id] ?? 0) >= STUCK_READINGS;
    if (warning.poor !== told.poor || cameraStuck !== told.cameraStuck) {
      told = { poor: warning.poor, cameraStuck };
      on.link(told);
    }
    for (const [key, track] of remote) {
      const [who, name] = key.split("\n") as [string, TrackName];
      const live = list.tracks.some((t) => t.identity === who && t.name === name && !t.muted);
      if (name !== "camera" || !live || askedAgain.has(track.id) || (seenStuck[track.id] ?? 0) < STUCK_READINGS)
        continue;
      askedAgain.add(track.id);
      s.resubscribe(who, name);
    }
  };
  const sampler = setInterval(() => void sample(), LINK_EVERY_MS);
  stops.push(() => clearInterval(sampler));
  s.onList((next) => {
    list = next;
    members();
  });
  s.onTrack((who, name, track) => {
    const key = keyOf(who, name);
    if (track) remote.set(key, track);
    else remote.delete(key);
    if (name === "mic") play(who, track);
    else for (const v of views.get(key) ?? []) v.show();
  });
  s.onStatus((status) => {
    if (status === "ended" || status === "moved") {
      if (leaving) return;
      cleanup();
    }
    // Moved (my newer device has the call) ends it here without a leave, which would take it from that device.
    on.status(status);
    if (status === "connected") members();
  });
  members();

  const sendState = (patch: Partial<typeof state>) => {
    state = { ...state, ...patch };
    s.setState(state);
    members();
  };

  let preview: CameraPreview | null = null;
  const startVideo = async (name: "camera" | "screen", get: () => Promise<MediaStream>, layers: LayerSpec[]) => {
    const track = (await get()).getVideoTracks()[0];
    if (!track) throw new CallMediaError("connect");
    if (name === "screen") track.contentHint = "detail";
    // A camera with a background picked goes out with it already on, so nobody ever sees the room it hides.
    const cut =
      name === "camera"
        ? await cutoutFor(track).catch(() => {
            on.backgroundFailed();
            return null;
          })
        : null;
    if (name === "camera" && (!cameraWanted || local.camera)) {
      track.stop();
      void cut?.stop().catch(() => {});
      return;
    }
    try {
      await s.publish(name, cut?.track ?? track, layers);
    } catch (error) {
      track.stop();
      void cut?.stop().catch(() => {});
      throw error;
    }
    local[name] = track;
    if (name === "camera") cutout = cut;
    sendState({ [name]: true });
    showAll();
    // The browser's own Stop sharing (or a camera unplugged) ends the track: unpublish it the same way.
    track.addEventListener("ended", () => {
      if (local[name] === track) void stopVideo(name);
    });
  };
  const startCamera = () => {
    const deviceId = savedCamera();
    return startVideo(
      "camera",
      () =>
        navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, ...(deviceId ? { deviceId } : {}) } }),
      CAMERA_LAYERS,
    );
  };
  const stopVideo = async (name: "camera" | "screen") => {
    const track = local[name];
    delete local[name];
    if (name === "camera") dropCutout();
    track?.stop();
    sendState({ [name]: false });
    showAll();
    if (track) await s.unpublish(name);
  };

  return {
    async setMic(next) {
      if (next && !local.mic) {
        const opened = await openMic();
        await s.publish("mic", opened.filter?.track ?? opened.raw).catch((error) => {
          dropMic(opened.raw, opened.filter, null);
          throw error;
        });
        takeMic(opened);
      } else if (next && local.mic?.readyState === "ended") await moveMic();
      // Muted keeps the track and its packets: the forwarding unit drops a track that goes quiet for long.
      if (local.mic) local.mic.enabled = next;
      sendState({ mic: next });
    },
    async setCamera(next) {
      cameraWanted = next;
      if (next === Boolean(local.camera)) return;
      // Off unpublishes, so the camera's light goes off too.
      if (next) await startCamera();
      else await stopVideo("camera");
    },
    async setScreen(next) {
      if (next === Boolean(local.screen)) return;
      if (next)
        await startVideo(
          "screen",
          () => navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }),
          SCREEN_LAYERS,
        );
      else await stopVideo("screen");
    },
    attachVideo(who, source, el) {
      const key = keyOf(who, source);
      const mine = who === identity;
      const want = () => {
        if (mine) return;
        s.want(who, source, bestLayer([...(views.get(key) ?? [])].map((v) => v.layer)));
      };
      // The tile shows as soon as the camera is on, often before its track arrives here: show it when it does.
      const view: View = {
        el,
        layer: layerFor(el),
        show() {
          const track = mine ? (source === "camera" ? camera() : local.screen) : remote.get(key);
          const current = el.srcObject instanceof MediaStream ? el.srcObject.getVideoTracks()[0] : undefined;
          if (track === current) return;
          el.srcObject = track ? new MediaStream([track]) : null;
          if (track) void el.play().catch(() => {});
        },
      };
      const set = views.get(key) ?? new Set();
      set.add(view);
      views.set(key, set);
      view.show();
      want();
      const resize =
        typeof ResizeObserver === "function"
          ? new ResizeObserver(() => {
              const layer = layerFor(el);
              if (layer === view.layer) return;
              view.layer = layer;
              want();
            })
          : null;
      resize?.observe(el);
      return () => {
        resize?.disconnect();
        set.delete(view);
        if (!set.size) views.delete(key);
        el.srcObject = null;
        want();
      };
    },
    level: levelRef,
    async setBackground(next) {
      background = next;
      await preview?.setBackground(next);
      // A camera that is off takes the pick when it turns on.
      const raw = local.camera;
      if (!raw) return;
      if (next.kind === "off") {
        if (!cutout) return;
        await s.replace("camera", raw);
        dropCutout();
      } else {
        // What goes out now (the plain camera, or the last background) keeps going until the new cut-out has its
        // first picture, then the sent track is swapped: switching a running cut-out in place froze the camera.
        const old = cutout;
        const cut = await cutoutFor(raw);
        if (!cut) return;
        if (local.camera !== raw || cutout !== old || background !== next) {
          void cut.stop().catch(() => {});
          return;
        }
        cutout = cut;
        try {
          await s.replace("camera", cut.track);
        } catch (error) {
          if (cutout === cut) {
            cutout = old;
            void cut.stop().catch(() => {});
          }
          throw error;
        }
        void old?.stop().catch(() => {});
      }
      showAll();
    },
    async previewCamera(el) {
      const { openCameraPreview } = await import("./camera-preview");
      const mine = await openCameraPreview(el, savedCamera(), savedBackground());
      preview = mine;
      return () => {
        if (preview === mine) preview = null;
        mine.stop();
      };
    },
    async setCameraDevice(deviceId) {
      await preview?.setDevice(deviceId);
      // ponytail: a live camera goes off and back on with the new device; swapping it in place (`s.replace`, with a
      // fresh cut-out) would skip the gap.
      if (local.camera) {
        await stopVideo("camera");
        await startCamera();
      }
    },
    setVolume(who, volume) {
      volumes.set(who, volume);
      const el = audio.get(who);
      if (el) el.volume = volume;
    },
    async setHand(up) {
      sendState({ hand: up ? Math.round(Date.now()) : null });
    },
    async setDevice(kind, deviceId) {
      if (kind === "audiooutput") {
        output = deviceId;
        await Promise.all([...audio.values()].map((el) => el.setSinkId?.(deviceId ?? "").catch(() => {})));
        return;
      }
      input = deviceId;
      // A failed switch keeps the microphone the call has; one that couldn't start gives the system's and says so.
      const moved = await moveMic();
      if (moved?.fellBack) throw new CallMediaError("device");
    },
    async setNoise(next) {
      noise = next;
      await moveMic();
    },
    async rtt() {
      const report = await pc?.getStats().catch(() => null);
      return report ? rttOfStats(report.values() as Iterable<Record<string, unknown>>) : null;
    },
    async setAgentCamera(agentId, on) {
      await options.media({ op: "agent_camera", sessionId: s.sessionId, agentId, on });
    },
    disconnect() {
      if (leaving) return;
      leaving = true;
      preview?.stop();
      cleanup();
      void s.close();
    },
  };
}

/** A new join's ICE servers. */
async function freshIce(refresh: NonNullable<CallMediaOptions["refresh"]>) {
  const join = await refresh();
  return { iceServers: join.iceServers, expiresAt: join.expiresAt };
}
