import { SHARED_SEAT } from "@agenteschat/client/lib/seat";
import { type ScreenEvent, ScreenSession } from "./session";

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(text: string): void };
    /** What the phone app calls with `injectJavaScript`. */
    agentScreen?: ScreenSession;
  }
}

const post = (event: ScreenEvent) => window.ReactNativeWebView?.postMessage(JSON.stringify(event));
const target = document.getElementById("screen");
const query = new URLSearchParams(window.location.search);
const orgId = query.get("o");
const agentId = query.get("a");
// A browser card's view of the screen (ADR 0058 §7): watch only.
const preview = query.get("p") === "1";
// The right hand's shared place on the workspace's computer instead of the viewer's own (ADR 0175).
const seat = query.get("s") === SHARED_SEAT ? SHARED_SEAT : undefined;

// noVNC loads apart, as on the web. The app waits for `ready` before it asks for anything.
if (target && orgId && agentId) {
  // As it loads, noVNC decodes a test H.264 frame and waits for it (a top-level await in its `core/util/browser.js`),
  // only to offer H.264 where the device decodes it. The agents' desktops (Xvnc, ADR 0058) never send H.264, and in
  // Android's WebView that wait may never end: noVNC never loaded, the page never said `ready`, and the screen stayed
  // on opening (ADR 0098). With no `VideoDecoder` the check answers no at once.
  Reflect.deleteProperty(window, "VideoDecoder");
  void import("@novnc/novnc").then(({ default: RFB }) => {
    window.agentScreen = new ScreenSession(
      target,
      { orgId, agentId, base: window.location, ...(preview ? { preview } : {}), ...(seat ? { seat } : {}) },
      {
        createRfb: (el, channel) => new RFB(el, channel, { shared: true }),
        createSocket: (url) => new WebSocket(url),
        post,
      },
    );
    post({ type: "ready" });
  });
}
