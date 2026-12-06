import { isObject, MAX_FRAME_BYTES } from "@agenteschat/adapters/machine-protocol";
import {
  PAGE_LAYOUT_LIMITS,
  PAGE_LAYOUT_SCRIPT,
  PAGE_SNAPSHOT_SCRIPT,
  type PageLayout,
  type PageLayoutRequest,
  type PageSnapshot,
} from "@agenteschat/adapters/page-layout";
import type { StreamSocket } from "./browser";
import { RunnerError } from "./errors";

/**
 * Screens laid out by the agent's browser, and its tab captured as markup (ADR 0276).
 *
 * `browser.layout` runs in a browser context of its own on the agent's Chrome (`Target.createBrowserContext`): no
 * cookies, storage or tabs of the agent's, a hidden background page in it, every request it makes failed
 * (`Fetch.failRequest`, `BlockedByClient`) so the markup reaches no network, the viewport at the asked size. The
 * context is disposed whatever happens, and with the socket it was made on (`disposeOnDetach`), so nothing is left
 * when the runner stops mid-way. `browser.snapshot` evaluates the capture script on the agent's tab through that tab's
 * own DevTools socket, in a world of its own (the page's scripts never see it), with the cross-origin style sheets
 * read through DevTools since the page can't read them itself.
 */

type Params = Record<string, unknown>;

/** The blank standards-mode page the layout script fills (a fragment would leave the page in quirks mode). */
const BLANK = "<!DOCTYPE html><html><head></head><body></body></html>";
/** A layout's reply leaves this much of the frame for its envelope. */
const FRAME_MARGIN = 64 * 1024;
/** How long ending a layout (disposing its context) may take. */
const DISPOSE_MS = 3000;
/** The cross-origin style sheets a capture reads through DevTools: their text, all together. */
const SHEET_CHARS = 2_000_000;

/** One DevTools socket with flat sessions: calls with answers, events to listeners. */
export interface Cdp {
  /** `always`: sent after an abort too (what ends the work). */
  call(method: string, params?: Params, sessionId?: string, always?: boolean): Promise<Params>;
  on(listener: (method: string, params: Params, sessionId: string) => void): void;
  close(): void;
}

/**
 * Opens a DevTools socket. The calls under way fail when `signal` aborts, and the socket stays open for what ends
 * the work (a layout's context disposed); every call fails once the socket closes.
 */
export function openCdp(url: string, connect: (url: string) => StreamSocket, signal: AbortSignal): Promise<Cdp> {
  return new Promise((resolve, reject) => {
    const socket = connect(url);
    let nextId = 1;
    let closed = false;
    const waiting = new Map<number, { resolve: (r: Params) => void; reject: (e: Error) => void }>();
    const listeners: ((method: string, params: Params, sessionId: string) => void)[] = [];
    const fail = (why: Error) => {
      if (closed) return;
      closed = true;
      for (const w of waiting.values()) w.reject(why);
      waiting.clear();
      reject(why);
      try {
        socket.close();
      } catch {
        // closed already
      }
    };
    let opened = false;
    const stopped = () => {
      const why = new RunnerError("internal", "The browser stopped answering");
      if (!opened) return fail(why);
      for (const w of waiting.values()) w.reject(why);
      waiting.clear();
    };
    signal.addEventListener("abort", stopped, { once: true });
    socket.onerror = () => fail(new RunnerError("browser_unavailable", "The browser couldn't be reached"));
    socket.onclose = () => fail(new RunnerError("browser_unavailable", "The browser closed"));
    socket.onmessage = (event) => {
      let msg: unknown;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (!isObject(msg)) return;
      if (typeof msg.id === "number") {
        const w = waiting.get(msg.id);
        if (!w) return;
        waiting.delete(msg.id);
        if (isObject(msg.error)) w.reject(new Error(String(msg.error.message ?? "DevTools refused")));
        else w.resolve(isObject(msg.result) ? msg.result : {});
        return;
      }
      if (typeof msg.method !== "string") return;
      const params = isObject(msg.params) ? msg.params : {};
      const sessionId = typeof msg.sessionId === "string" ? msg.sessionId : "";
      for (const l of listeners) l(msg.method, params, sessionId);
    };
    socket.onopen = () => {
      if (signal.aborted) return stopped();
      opened = true;
      resolve({
        call: (method, params = {}, sessionId, always = false) =>
          new Promise<Params>((res, rej) => {
            if (closed) return rej(new RunnerError("browser_unavailable", "The browser closed"));
            if (signal.aborted && !always) return rej(new RunnerError("internal", "The browser stopped answering"));
            const id = nextId++;
            waiting.set(id, { resolve: res, reject: rej });
            socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
          }),
        on: (listener) => {
          listeners.push(listener);
        },
        close: () => {
          signal.removeEventListener("abort", stopped);
          if (closed) return;
          closed = true;
          for (const w of waiting.values()) w.reject(new RunnerError("internal", "Stopped"));
          waiting.clear();
          try {
            socket.close();
          } catch {
            // closed already
          }
        },
      });
    };
  });
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** What is wrong with a `browser.layout` request, or null. The server checks the same; the runner never trusts it. */
export function layoutRequestProblem(request: unknown): string | null {
  const limits = PAGE_LAYOUT_LIMITS;
  if (!isObject(request)) return "The layout request is missing";
  if (typeof request.html !== "string") return "The markup is missing";
  if (request.html.length > limits.html) return `The markup is longer than ${limits.html} characters`;
  if (!finite(request.width) || request.width < limits.minWidth || request.width > limits.maxWidth) {
    return `The width must be between ${limits.minWidth} and ${limits.maxWidth} px`;
  }
  if (
    request.height !== undefined &&
    (!finite(request.height) || request.height < 1 || request.height > limits.maxHeight)
  ) {
    return `The height must be between 1 and ${limits.maxHeight} px`;
  }
  const base = request.base;
  if (!isObject(base) || typeof base.family !== "string" || typeof base.color !== "string" || !finite(base.size)) {
    return "The base font is missing";
  }
  if (base.family.length > 200 || base.color.length > 100 || base.size <= 0 || base.size > 400) {
    return "The base font isn't one a page can use";
  }
  if (!Array.isArray(request.fonts)) return "The fonts are missing";
  let chars = 0;
  for (const f of request.fonts) {
    if (!isObject(f) || typeof f.family !== "string" || typeof f.data !== "string" || typeof f.weight !== "string") {
      return "A font is missing its family, weight or data";
    }
    if (f.family.length > 200 || f.weight.length > 20) return "A font's family or weight is too long";
    chars += f.data.length;
  }
  if (chars > limits.fontChars) return `The fonts are larger than ${limits.fontChars} characters`;
  if (request.pictures !== undefined) {
    if (!isObject(request.pictures)) return "The pictures must be sizes by address";
    const entries = Object.entries(request.pictures);
    if (entries.length > limits.pictures) return `A layout places ${limits.pictures} pictures at most`;
    for (const [src, size] of entries) {
      if (src.length > 4096) return "A picture's address is too long";
      if (!isObject(size) || !finite(size.w) || !finite(size.h) || size.w <= 0 || size.h <= 0) {
        return "A picture's size is missing";
      }
      if (size.w > 20_000 || size.h > 20_000) return "A picture is larger than 20000 px";
    }
  }
  return null;
}

/** The layout as it fits a reply frame: pieces left out from the last (the topmost) on, and named. */
export function fitLayout(layout: PageLayout, maxBytes = MAX_FRAME_BYTES - FRAME_MARGIN): PageLayout {
  const size = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
  let total = size(layout);
  if (total <= maxBytes) return layout;
  const note = (n: number) => `The layout was too large to send: its last ${n} pieces were left out`;
  total += size(note(layout.nodes.length)) + 4;
  let keep = layout.nodes.length;
  while (keep > 0 && total > maxBytes) {
    keep--;
    total -= size(layout.nodes[keep]) + 1;
  }
  if (total > maxBytes) throw new RunnerError("too_large", "The laid-out page is too large to send");
  return { ...layout, nodes: layout.nodes.slice(0, keep), notes: [...layout.notes, note(layout.nodes.length - keep)] };
}

/** Whether what the script returned is a layout (the page could have replaced what it answers with). */
function isLayout(v: unknown): v is PageLayout {
  return (
    isObject(v) &&
    finite(v.width) &&
    finite(v.height) &&
    typeof v.source === "string" &&
    Array.isArray(v.elements) &&
    Array.isArray(v.nodes) &&
    Array.isArray(v.notes)
  );
}

function isSnapshot(v: unknown): v is PageSnapshot {
  return (
    isObject(v) &&
    typeof v.html === "string" &&
    finite(v.width) &&
    finite(v.height) &&
    typeof v.url === "string" &&
    Array.isArray(v.notes)
  );
}

/** The script's exception as a few words (never the page's own text: the markup is ours, its errors are the script's). */
function thrown(result: Params): string | null {
  const details = result.exceptionDetails;
  if (!isObject(details)) return null;
  const ex = isObject(details.exception) ? details.exception : {};
  const text = typeof ex.description === "string" ? ex.description : String(details.text ?? "error");
  return text.split("\n")[0]?.slice(0, 300) ?? "error";
}

export interface LayoutOptions {
  /** The Chrome's browser endpoint (`ws://127.0.0.1:<port>/devtools/browser/<id>`). */
  wsUrl: string;
  connect: (url: string) => StreamSocket;
  request: PageLayoutRequest;
  /** The layouts' contexts and pages while they exist: the agent's traffic counter and tab list leave them out. */
  contexts: Set<string>;
  pages: Set<string>;
  signal?: AbortSignal;
}

/**
 * Lays out `request.html` in a context of its own on the agent's Chrome and returns what the page drew (ADR 0276 §1),
 * within `PAGE_LAYOUT_LIMITS.seconds`; the reply fits a frame (`fitLayout`).
 */
export async function layoutPage(o: LayoutOptions): Promise<PageLayout> {
  const timeout = AbortSignal.timeout(PAGE_LAYOUT_LIMITS.seconds * 1000);
  const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
  const timedOut = () =>
    timeout.aborted ? new RunnerError("internal", `The layout took longer than ${PAGE_LAYOUT_LIMITS.seconds} s`) : null;
  let cdp: Cdp | null = null;
  let contextId: string | null = null;
  let targetId: string | null = null;
  try {
    cdp = await openCdp(o.wsUrl, o.connect, signal);
    const made = await cdp.call("Target.createBrowserContext", { disposeOnDetach: true });
    if (typeof made.browserContextId !== "string") throw new RunnerError("internal", "The browser made no context");
    contextId = made.browserContextId;
    o.contexts.add(contextId);
    // Hidden and in the background: no window or tab anyone sees, and never one of the agent's tabs.
    const target = await cdp.call("Target.createTarget", {
      url: "about:blank",
      browserContextId: contextId,
      background: true,
      hidden: true,
    });
    if (typeof target.targetId !== "string") throw new RunnerError("internal", "The browser opened no page");
    targetId = target.targetId;
    o.pages.add(targetId);
    const attached = await cdp.call("Target.attachToTarget", { targetId, flatten: true });
    const session = typeof attached.sessionId === "string" ? attached.sessionId : "";
    if (!session) throw new RunnerError("internal", "The browser's page couldn't be reached");
    const link = cdp;
    // No network: every request the markup makes fails at once (pictures come as placeholders, fonts as data).
    link.on((method, params, sessionId) => {
      if (method !== "Fetch.requestPaused" || sessionId !== session || typeof params.requestId !== "string") return;
      void link
        .call("Fetch.failRequest", { requestId: params.requestId, errorReason: "BlockedByClient" }, session)
        .catch(() => undefined);
    });
    await link.call("Fetch.enable", { patterns: [{ urlPattern: "*" }] }, session);
    const { width, height } = o.request;
    await link.call(
      "Emulation.setDeviceMetricsOverride",
      { width: Math.round(width), height: Math.round(height ?? 900), deviceScaleFactor: 1, mobile: false },
      session,
    );
    await link.call("Emulation.setScrollbarsHidden", { hidden: true }, session).catch(() => undefined);
    await link
      .call(
        "Emulation.setEmulatedMedia",
        {
          media: "screen",
          features: [
            { name: "prefers-color-scheme", value: "light" },
            { name: "prefers-reduced-motion", value: "reduce" },
          ],
        },
        session,
      )
      .catch(() => undefined);
    const tree = await link.call("Page.getFrameTree", {}, session);
    const frame = isObject(tree.frameTree) && isObject(tree.frameTree.frame) ? tree.frameTree.frame : {};
    if (typeof frame.id !== "string") throw new RunnerError("internal", "The browser's page has no frame");
    await link.call("Page.setDocumentContent", { frameId: frame.id, html: BLANK }, session);
    const evaluated = await link.call(
      "Runtime.evaluate",
      {
        expression: `(${PAGE_LAYOUT_SCRIPT})(${JSON.stringify(o.request)})`,
        awaitPromise: true,
        returnByValue: true,
      },
      session,
    );
    const error = thrown(evaluated);
    if (error) throw new RunnerError("internal", `The page couldn't be laid out: ${error}`);
    const value = isObject(evaluated.result) ? evaluated.result.value : undefined;
    if (!isLayout(value)) throw new RunnerError("internal", "The page's layout came back empty");
    return fitLayout(value);
  } catch (err) {
    throw timedOut() ?? err;
  } finally {
    if (cdp && contextId) {
      const end = cdp;
      const id = contextId;
      await Promise.race([
        end.call("Target.disposeBrowserContext", { browserContextId: id }, undefined, true).catch(() => undefined),
        new Promise((r) => setTimeout(r, DISPOSE_MS)),
      ]);
    }
    cdp?.close();
    if (contextId) o.contexts.delete(contextId);
    if (targetId) o.pages.delete(targetId);
  }
}

export interface SnapshotOptions {
  /** The tab's own DevTools socket (`ws://127.0.0.1:<port>/devtools/page/<target>`). */
  pageUrl: string;
  connect: (url: string) => StreamSocket;
  signal?: AbortSignal;
}

/**
 * The tab as markup (ADR 0276 §3): `PAGE_SNAPSHOT_SCRIPT` in an isolated world of the tab, given the text of its
 * cross-origin style sheets (read through DevTools' CSS domain, as the page itself can't read their rules).
 */
export async function snapshotPage(o: SnapshotOptions): Promise<PageSnapshot> {
  const timeout = AbortSignal.timeout(PAGE_LAYOUT_LIMITS.seconds * 1000);
  const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
  let cdp: Cdp | null = null;
  try {
    cdp = await openCdp(o.pageUrl, o.connect, signal);
    const link = cdp;
    const tree = await link.call("Page.getFrameTree");
    const frame = isObject(tree.frameTree) && isObject(tree.frameTree.frame) ? tree.frameTree.frame : {};
    if (typeof frame.id !== "string") throw new RunnerError("internal", "The tab has no page");
    const sheets = await crossOriginSheets(link, typeof frame.url === "string" ? frame.url : "");
    const world = await link.call("Page.createIsolatedWorld", { frameId: frame.id, worldName: "agentes-snapshot" });
    if (typeof world.executionContextId !== "number") throw new RunnerError("internal", "The tab can't be read");
    const evaluated = await link.call("Runtime.evaluate", {
      expression: `(${PAGE_SNAPSHOT_SCRIPT})(${JSON.stringify({ sheets })})`,
      contextId: world.executionContextId,
      awaitPromise: true,
      returnByValue: true,
    });
    const error = thrown(evaluated);
    if (error) throw new RunnerError("internal", `The page couldn't be captured: ${error}`);
    const value = isObject(evaluated.result) ? evaluated.result.value : undefined;
    if (!isSnapshot(value)) throw new RunnerError("internal", "The page's capture came back empty");
    return value;
  } catch (err) {
    if (timeout.aborted)
      throw new RunnerError("internal", `The capture took longer than ${PAGE_LAYOUT_LIMITS.seconds} s`);
    throw err;
  } finally {
    cdp?.close();
  }
}

/**
 * The text of the tab's style sheets from other origins, by address: the page's own script can't read their rules
 * (CORS), DevTools can. Up to `SHEET_CHARS` in all; the rest are named in the capture's notes by the script.
 */
async function crossOriginSheets(link: Cdp, pageUrl: string): Promise<Record<string, string>> {
  let origin = "";
  try {
    origin = new URL(pageUrl).origin;
  } catch {
    return {};
  }
  const found: string[] = [];
  const seen = new Map<string, string>();
  link.on((method, params) => {
    if (method !== "CSS.styleSheetAdded" || !isObject(params.header)) return;
    const h = params.header;
    if (h.origin !== "regular" || typeof h.sourceURL !== "string" || typeof h.styleSheetId !== "string") return;
    try {
      if (new URL(h.sourceURL).origin === origin) return;
    } catch {
      return;
    }
    if (!seen.has(h.sourceURL)) {
      seen.set(h.sourceURL, h.styleSheetId);
      found.push(h.sourceURL);
    }
  });
  const out: Record<string, string> = {};
  try {
    await link.call("DOM.enable");
    await link.call("CSS.enable");
    let chars = 0;
    for (const url of found) {
      const got = await link.call("CSS.getStyleSheetText", { styleSheetId: seen.get(url) }).catch(() => ({}) as Params);
      if (typeof got.text !== "string" || chars + got.text.length > SHEET_CHARS) continue;
      chars += got.text.length;
      out[url] = got.text;
    }
  } catch {
    // Without DevTools' CSS domain the capture names those sheets instead.
  } finally {
    await link.call("CSS.disable").catch(() => undefined);
    await link.call("DOM.disable").catch(() => undefined);
  }
  return out;
}
