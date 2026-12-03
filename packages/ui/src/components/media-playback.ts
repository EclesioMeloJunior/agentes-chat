/** Only one thing plays at a time (a voice message or a video): starting one stops the one before. */
let current: (() => void) | null = null;

/** `stop` is about to play: stops whatever else was playing. */
export function claimPlayback(stop: () => void) {
  if (current && current !== stop) current();
  current = stop;
}

/** `stop` stopped by itself (paused, ended, gone): nothing to stop anymore. */
export function releasePlayback(stop: () => void) {
  if (current === stop) current = null;
}

/** Stops whatever plays: called by anything else about to make sound (listening back to a recording). */
export function stopPlayback() {
  const stop = current;
  current = null;
  stop?.();
}

/** Where a video is and how it plays: what passes from a chat tile to the viewer opened over it, and back. */
export interface PlaybackState {
  time: number;
  playing: boolean;
  speed: number;
  muted: boolean;
  volume: number;
}

export const playbackOf = (v: HTMLVideoElement): PlaybackState => ({
  time: v.currentTime,
  playing: !v.paused && !v.ended,
  speed: v.playbackRate,
  muted: v.muted,
  volume: v.volume,
});

interface Seat {
  video: HTMLVideoElement;
  take: (state: PlaybackState) => void;
}

/** The chat tiles on screen, by file. */
const tiles = new Map<string, Seat[]>();

/**
 * A chat tile of the file `key` is on screen. Another tile of it playing (the channel's, as its thread opens) stops and
 * this one goes on from its moment, so one copy plays, the one just shown. Returns its leaving, which gives that tile
 * this one's moment, still playing if this one was: one playback across both, as a voice message's shared element.
 */
export function seatTile(key: string, seat: Seat): () => void {
  const seats = tiles.get(key) ?? [];
  const from = seats.find((s) => !s.video.paused);
  tiles.set(key, [...seats, seat]);
  const state = from ? playbackOf(from.video) : undefined;
  if (from && state) {
    from.video.pause();
    seat.take(state);
  }
  return () => {
    const left = (tiles.get(key) ?? []).filter((s) => s !== seat);
    if (left.length) tiles.set(key, left);
    else tiles.delete(key);
    if (!from || !state || !left.includes(from)) return;
    from.take(seat.video.readyState >= 1 ? playbackOf(seat.video) : state);
  };
}

/** A sound and every copy of it on screen, which all show and move its one element. */
interface Sound {
  audio: HTMLAudioElement | null;
  copies: Set<SoundCopy>;
  /** Pauses it: what `claimPlayback` holds while it plays. */
  stop: () => void;
}
export interface SoundCopy {
  /** The shared element was made, or dropped (null) after it failed. */
  change: (audio: HTMLAudioElement | null) => void;
  /** It failed to load or play: each copy says so (or gives its place back). */
  failed: () => void;
}
const sounds = new Map<string, Sound>();

/** The element `src` plays in now, once a copy of it has played. */
export const soundOf = (src: string) => sounds.get(src)?.audio ?? null;

/**
 * A copy of the sound `src` is on screen (a voice message in its channel and in its thread): every copy shows and moves
 * one element, so opening another copy goes on where the sound is. Returns its leaving: the last copy to leave stops
 * the sound and lets it go.
 */
export function joinSound(src: string, copy: SoundCopy): () => void {
  let sound = sounds.get(src);
  if (!sound) {
    const made: Sound = { audio: null, copies: new Set(), stop: () => made.audio?.pause() };
    sound = made;
    sounds.set(src, made);
  }
  sound.copies.add(copy);
  const joined = sound;
  return () => {
    joined.copies.delete(copy);
    if (joined.copies.size || sounds.get(src) !== joined) return;
    sounds.delete(src);
    joined.audio?.pause();
    releasePlayback(joined.stop);
  };
}

/** The element `src` plays in, made on its first play (never before: a list of voice messages loads none of them). */
export function soundElement(src: string): { audio: HTMLAudioElement; stop: () => void; made: boolean } {
  const sound = sounds.get(src);
  if (!sound) throw new Error("soundElement: no copy of this sound is on screen");
  if (sound.audio) return { audio: sound.audio, stop: sound.stop, made: false };
  const a = new Audio(src);
  a.onerror = () => soundFailed(src, a);
  const { stop } = sound;
  // Paused from any copy, by another sound starting, or at its end: nothing to stop anymore.
  a.addEventListener("pause", () => releasePlayback(stop));
  a.addEventListener("ended", () => releasePlayback(stop));
  sound.audio = a;
  for (const copy of sound.copies) copy.change(a);
  return { audio: a, stop: sound.stop, made: true };
}

/**
 * The element `a` of `src` failed (its error and its play() both say so: heard once per element). A media element
 * that failed stays failed, so it's dropped: the next press makes a new one, which asks the server again (and, from a
 * bucket, gets a new signed link).
 */
export function soundFailed(src: string, a: HTMLAudioElement) {
  const sound = sounds.get(src);
  if (!sound || sound.audio !== a) return;
  a.pause();
  sound.audio = null;
  releasePlayback(sound.stop);
  for (const copy of sound.copies) {
    copy.change(null);
    copy.failed();
  }
}

/**
 * A viewer of the file `key` opens over the chat (`video` is its own): the tile that plays it, or else the one started
 * and paused, stops and the viewer goes on from there. Returns the closing, which gives the tile the viewer's moment,
 * paused (the tile's own state back when the viewer never loaded). A tile never started hands nothing over.
 */
export function takeOver(key: string, video: HTMLVideoElement, take: (state: PlaybackState) => void) {
  const seats = tiles.get(key) ?? [];
  const from = seats.find((s) => !s.video.paused) ?? seats.find((s) => s.video.currentTime > 0);
  if (!from) return undefined;
  const state = playbackOf(from.video);
  from.video.pause();
  take(state);
  return () => {
    if (!tiles.get(key)?.includes(from)) return;
    from.take(video.readyState >= 1 ? { ...playbackOf(video), playing: false } : state);
  };
}
