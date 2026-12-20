import type { RecorderHandle } from "@agenteschat/client";

declare global {
  interface Window {
    __agentesRecorder?: RecorderHandle;
  }
}

/** The recorder's own handle on this page, if the page is the recording view. */
export const recorderHandle = () => (typeof window === "undefined" ? undefined : window.__agentesRecorder);

/**
 * The page the recorder opens (`/record/<callId>`), with its token put on the window before the app loaded. Its own
 * module, so the app's entry checks it without loading the view and the call's stage.
 */
export const onRecordingView = () =>
  window.location.pathname.startsWith("/record/") && typeof recorderHandle()?.token === "string";
