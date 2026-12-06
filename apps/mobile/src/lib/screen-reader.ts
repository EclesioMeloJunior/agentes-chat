import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

/** Whether a screen reader is on: read once for the whole app, and followed. */
let readerOn = false;
let readerRead = false;
const readerListeners = new Set<() => void>();

function subscribeReader(listener: () => void) {
  if (!readerRead) {
    readerRead = true;
    const set = (on: boolean) => {
      readerOn = on;
      for (const l of readerListeners) l();
    };
    void AccessibilityInfo.isScreenReaderEnabled().then(set);
    AccessibilityInfo.addEventListener("screenReaderChanged", set);
  }
  readerListeners.add(listener);
  return () => {
    readerListeners.delete(listener);
  };
}

/** Whether VoiceOver or TalkBack is on, as it changes (a message's menu builds early, a video keeps its controls). */
export const useScreenReaderOn = () => useSyncExternalStore(subscribeReader, () => readerOn);
