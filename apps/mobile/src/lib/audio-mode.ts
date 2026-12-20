import { setAudioModeAsync } from "expo-audio";
import { allowFeedbackWhileRecording } from "./voice-session";

/**
 * The app's audio session, one owner at a time (ADR 0070, ADR 0100). By default it is the app's own sounds: mixed with
 * the person's music and silent in silent mode. A voice playing or recording takes it over (heard in silent mode, the
 * music paused) and gives it back once it ends; it was never given back, so after one voice message every sound of
 * the app rang in silent mode and stopped the music.
 */

/** A stopped voice gives the session back after this, unless another voice starts meanwhile (the next row, the take). */
export const VOICE_RELEASE_MS = 600;

let release: ReturnType<typeof setTimeout> | null = null;
/** A call holds the session: the call's own audio library set it up, and voice messages wait until it ends. */
let calling = false;

/** Whether a call holds the audio session now: voice messages neither record nor play meanwhile. */
export const inCall = () => calling;

/** Thrown by `voiceAudio` during a call: the screen says so rather than fighting the call for the session. */
export class InCallError extends Error {
  constructor() {
    super("in a call");
  }
}
const cancelRelease = () => {
  if (release) clearTimeout(release);
  release = null;
};

/** The app's own sounds own the session: mixed with the music, silent in silent mode. */
export function appAudio(): Promise<void> {
  cancelRelease();
  if (calling) return Promise.resolve();
  return setAudioModeAsync({
    allowsRecording: false,
    playsInSilentMode: false,
    interruptionMode: "mixWithOthers",
    shouldPlayInBackground: false,
  }).catch(() => undefined);
}

/**
 * A voice plays (`recording` false) or records: heard in silent mode, alone. Playing, it goes on with the app in the
 * background, as a messaging app's voice notes do (the system shows it with its controls, `playback.ts`; alone, as
 * the system's controls need); a take stays in the app. Recording, the take's haptics still reach the hand: iOS mutes
 * them while the session records unless told otherwise, and the audio library never does.
 */
export function voiceAudio(recording: boolean): Promise<void> {
  cancelRelease();
  if (calling) return Promise.reject(new InCallError());
  return setAudioModeAsync({
    allowsRecording: recording,
    playsInSilentMode: true,
    interruptionMode: "doNotMix",
    shouldPlayInBackground: !recording,
  }).then(() => {
    if (recording) allowFeedbackWhileRecording();
  });
}

/** A voice stopped: the app's sounds get the session back in a moment, unless another voice takes it first. */
export function releaseVoiceAudio() {
  cancelRelease();
  if (calling) return;
  release = setTimeout(() => {
    release = null;
    void appAudio();
  }, VOICE_RELEASE_MS);
}

/**
 * The third owner: a call. The call's audio library sets the session up itself (play and record, voice processing), so
 * this only takes it from the voices (`stopVoices`: what plays or records now stops) and keeps them out until the call
 * gives it back with `endCallAudio`, which hands it to the app's own sounds.
 */
export function callAudio(stopVoices: () => void) {
  cancelRelease();
  calling = true;
  stopVoices();
}

/** The call ended: the app's own sounds own the session again. */
export function endCallAudio(): Promise<void> {
  if (!calling) return Promise.resolve();
  calling = false;
  return appAudio();
}
