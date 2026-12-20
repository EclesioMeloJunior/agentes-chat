/**
 * One loop draws every agent camera on screen, and only those: about 15 frames a second, nothing while the tab is
 * hidden or a camera is scrolled away, and one still frame per change with reduced motion (or for a still preview).
 * The rooms' code loads the first time a camera shows.
 */
import type { CameraFrame } from "./draw";

type Draw = typeof import("./draw").drawCamera;

interface Cam {
  canvas: HTMLCanvasElement;
  get: () => CameraFrame;
  still: boolean;
  /** Device pixels per CSS pixel: the art is 160×90, so 1 is plenty, a preview takes less. */
  res: number;
  seen: boolean;
  /** A still camera draws again only after a change. */
  dirty: boolean;
}

const FRAME_MS = 66;
const cams = new Set<Cam>();
const byCanvas = new Map<Element, Cam>();
let draw: Draw | null = null;
let loading: Promise<void> | null = null;
let io: IntersectionObserver | null = null;
let raf = 0;
let last = 0;

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Loads the rooms and reactions once (a chunk of its own). */
export function loadCamera(): Promise<void> {
  loading ??= import("./draw").then((m) => {
    draw = m.drawCamera;
    for (const c of cams) c.dirty = true;
    kick();
  });
  return loading;
}

function frame(ms: number) {
  raf = 0;
  if (cams.size === 0) return;
  const still = reduced();
  if (draw && !document.hidden && ms - last >= FRAME_MS) {
    last = ms;
    for (const c of cams) {
      if (!c.seen) continue;
      const calm = still || c.still;
      if (calm && !c.dirty) continue;
      c.dirty = draw(c.canvas, c.get(), calm, c.res) && calm;
    }
  }
  if ([...cams].some((c) => c.seen && (c.dirty || !(still || c.still)))) raf = requestAnimationFrame(frame);
}

function kick() {
  if (!raf && cams.size > 0) raf = requestAnimationFrame(frame);
}

/** Starts drawing `canvas`; returns what stops it. `get` is read each frame. */
export function watchCamera(
  canvas: HTMLCanvasElement,
  get: () => CameraFrame,
  opts: { still?: boolean; res?: number },
) {
  const cam: Cam = { canvas, get, still: !!opts.still, res: opts.res ?? 1, seen: true, dirty: true };
  cams.add(cam);
  byCanvas.set(canvas, cam);
  if (typeof IntersectionObserver === "function") {
    io ??= new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const c = byCanvas.get(e.target);
          if (!c) continue;
          c.seen = e.isIntersecting;
          if (c.seen) c.dirty = true;
        }
        kick();
      },
      { rootMargin: "80px" },
    );
    cam.seen = false;
    io.observe(canvas);
  }
  void loadCamera();
  kick();
  return {
    /** Something the frame reads changed: a still camera draws again. */
    changed() {
      cam.dirty = true;
      kick();
    },
    stop() {
      cams.delete(cam);
      byCanvas.delete(canvas);
      io?.unobserve(canvas);
    },
  };
}

if (typeof document !== "undefined")
  document.addEventListener("visibilitychange", () => {
    for (const c of cams) c.dirty = true;
    kick();
  });
