import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

type AndroidHaptic = `${Haptics.AndroidHaptics}`;

/**
 * Android constants newer than some phones we run on: the API level each came in, and the older one that plays the
 * same effect on stock Android (expo-haptics rejects a constant the phone doesn't have). The rest exist on every level.
 */
const ANDROID_SINCE: Partial<Record<AndroidHaptic, { api: number; older: AndroidHaptic }>> = {
  "segment-tick": { api: 34, older: "context-click" },
  confirm: { api: 30, older: "virtual-key" },
  reject: { api: 30, older: "long-press" },
};

const ANDROID = Platform.OS === "android";
const ANDROID_API = ANDROID && typeof Platform.Version === "number" ? Platform.Version : 0;

/**
 * Android plays the system's own touch feedback (`View.performHapticFeedback`): the same short clicks as its own
 * controls, and nothing when the person turned touch feedback off. expo-haptics' impact, selection and notification
 * run the vibration motor there instead, a longer buzz that ignores that setting.
 */
function android(haptic: AndroidHaptic) {
  const since = ANDROID_SINCE[haptic];
  const played = since && ANDROID_API < since.api ? since.older : haptic;
  Haptics.performAndroidHapticsAsync(played as Haptics.AndroidHaptics).catch(() => {});
}

type Kind = "light" | "firm" | "medium" | "selection" | "success" | "warning" | "error";

/**
 * Two touches this close are one touch told twice (a press's tap and its handler's own, a hold's and its menu's): the
 * first is played and a second as strong or weaker dropped (`STRENGTH`); a stronger one (a press's tap, then the firm
 * tap of the stop it does) still plays.
 */
const SAME_MS = 50;
const STRENGTH: Partial<Record<Kind, number>> = { selection: 0, light: 1, medium: 2, firm: 3 };
/**
 * An outcome (done, a warning, a failure) is felt once: a screen that buzzes as a save ends and the toast saying so,
 * which buzzes as it comes in a frame later, are one outcome, as is the tap a toast brings right after a failure. A tap
 * never hides an outcome that follows it.
 */
const OUTCOME_MS = 450;
let last: { kind: Kind | null; at: number } = { kind: null, at: 0 };

/** Whether `kind` repeats what was just felt (`SAME_MS`, `OUTCOME_MS`); if not, it is the one felt last. */
function repeats(kind: Kind): boolean {
  const now = Date.now();
  const since = now - last.at;
  const before = last.kind;
  const strength = STRENGTH[kind];
  const beforeStrength = before === null ? undefined : STRENGTH[before];
  const outcomeBefore = before !== null && beforeStrength === undefined && since < OUTCOME_MS;
  const repeat =
    strength === undefined
      ? outcomeBefore
      : (beforeStrength !== undefined && since < SAME_MS && beforeStrength >= strength) ||
        (outcomeBefore && kind === "light");
  if (!repeat) last = { kind, at: now };
  return repeat;
}

/**
 * Light taps for presses (and sending), a firm one for stopping, a success for confirmed holds. Never throws
 * (some devices have no haptics), never plays the same touch twice (`repeats`), and never waits: each call hands the
 * native side its pattern and returns.
 */
export const haptics = {
  light: () => {
    if (repeats("light")) return;
    if (ANDROID) return android("context-click");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  },
  /** A firm tap: stopping an agent. */
  firm: () => {
    if (repeats("firm")) return;
    if (ANDROID) return android("virtual-key");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid).catch(() => {});
  },
  /** A hold that took. */
  medium: () => {
    if (repeats("medium")) return;
    if (ANDROID) return android("long-press");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  },
  selection: () => {
    if (repeats("selection")) return;
    if (ANDROID) return android("segment-tick");
    Haptics.selectionAsync().catch(() => {});
  },
  success: () => {
    if (repeats("success")) return;
    if (ANDROID) return android("confirm");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  },
  warning: () => {
    if (repeats("warning")) return;
    if (ANDROID) return android("reject");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  },
  /** Something didn't work (connecting a service failed). */
  error: () => {
    if (repeats("error")) return;
    if (ANDROID) return android("reject");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
  },
};
