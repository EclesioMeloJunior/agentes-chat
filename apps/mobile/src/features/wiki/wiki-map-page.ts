import { originOf } from "@agenteschat/client/lib/server";
import type { WikiScene, WikiView } from "@agenteschat/client/lib/wiki-scene";

/**
 * The wiki's map views on the phone: the app's side of the server's `/wiki-map.html`, in a WebView. The page holds no
 * session: the app sends it the scene it built (`buildWikiScene`) and hears which page was tapped. A server older
 * than the page answers with the web app instead, which never says `ready`: the screen then shows the plain graph.
 * Mirrored in apps/web/src/wiki-map/main.ts.
 */
export type WikiMapCall =
  | {
      type: "scene";
      kind: Exclude<WikiView, "graph">;
      scene: WikiScene;
      reduced: boolean;
      top: number;
      bottom: number;
      /** The folder filter and the picked page, laid on a stage drawn afresh (another view). */
      isolate: number;
      focus: string | null;
    }
  | { type: "focus"; slug: string | null }
  | { type: "isolate"; folder: number };
export type WikiMapEvent = { type: "ready" } | { type: "focus"; slug: string | null };

/** How long the page has to say `ready` before the screen gives up on it. */
export const WIKI_MAP_READY_MS = 10_000;

export const wikiMapUrl = (server: string) => `${server}/wiki-map.html`;

/** Only the server's own page ever loads in it: never a link, a redirect or a frame. */
export function wikiMapStays(server: string, url: string): boolean {
  const page = new URL(wikiMapUrl(server));
  try {
    const to = new URL(url);
    return to.origin === page.origin && to.pathname === page.pathname;
  } catch {
    return false;
  }
}

/** A call to the page, as `injectJavaScript` runs it. */
export const wikiMapScript = (call: WikiMapCall) => `window.wikiMap&&window.wikiMap(${JSON.stringify(call)});true;`;

/** One message from the server's page, or null for anything else. */
export function wikiMapEvent(server: string, from: { url: string; data: string }): WikiMapEvent | null {
  if (originOf(from.url) !== new URL(server).origin) return null;
  let m: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(from.data);
    if (typeof parsed !== "object" || parsed === null) return null;
    m = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (m.type === "ready") return { type: "ready" };
  if (m.type === "focus" && (m.slug === null || typeof m.slug === "string")) return { type: "focus", slug: m.slug };
  return null;
}
