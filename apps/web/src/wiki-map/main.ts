import "@fontsource-variable/source-sans-3/index.css";
import type { WikiScene } from "@agenteschat/client/lib/wiki-scene";
import { mountWikiScene, type SceneHandle, type SceneKind } from "../wiki-scene";

/**
 * The wiki's map on the phone (`wiki-map.html`, in the app's WebView): the same canvas views as the web's, drawn from
 * the scene the app sends. The page holds no session and reads nothing: the app gives it the scene, and hears back
 * which page was tapped.
 * Its calls and events are mirrored in apps/mobile/src/features/wiki/wiki-map-page.ts.
 */
export type WikiMapCall =
  | {
      type: "scene";
      kind: SceneKind;
      scene: WikiScene;
      reduced: boolean;
      top: number;
      bottom: number;
      isolate: number;
      focus: string | null;
    }
  | { type: "focus"; slug: string | null }
  | { type: "isolate"; folder: number };
export type WikiMapEvent = { type: "ready" } | { type: "focus"; slug: string | null };

declare global {
  interface Window {
    /** What the phone app calls with `injectJavaScript`. */
    wikiMap?: (call: WikiMapCall) => void;
  }
}

const post = (event: WikiMapEvent) => window.ReactNativeWebView?.postMessage(JSON.stringify(event));
const canvas = document.getElementById("map") as HTMLCanvasElement | null;
let shown: { kind: SceneKind; reduced: boolean; handle: SceneHandle } | null = null;

window.wikiMap = (call) => {
  if (!canvas) return;
  if (call.type === "focus") return shown?.handle.setFocus(call.slug);
  if (call.type === "isolate") return shown?.handle.setIsolate(call.folder);
  if (shown && shown.kind === call.kind && shown.reduced === call.reduced) return shown.handle.setScene(call.scene);
  shown?.handle.destroy();
  const handle = mountWikiScene(call.kind, canvas, call.scene, {
    reduced: call.reduced,
    phone: true,
    room: { top: call.top, bottom: call.bottom, side: 12, panel: 0 },
    onFocus: (slug) => post({ type: "focus", slug }),
  });
  handle.setIsolate(call.isolate);
  if (call.focus) handle.setFocus(call.focus);
  shown = { kind: call.kind, reduced: call.reduced, handle };
};
window.addEventListener("resize", () => shown?.handle.resize());
post({ type: "ready" });
