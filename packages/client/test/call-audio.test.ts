import { expect, test } from "bun:test";
import {
  CALL_AUDIO_DEFAULT,
  callAudioOf,
  callQualityOf,
  followFloor,
  heardVolume,
  LINK_WARNING_START,
  type LinkReading,
  linkReading,
  linkWarningStep,
  MUTED_SPEECH_START,
  micConstraints,
  micLive,
  mutedSpeechLoud,
  mutedSpeechStep,
  rttOfStats,
  speakingThreshold,
  stuckStep,
  withDeafenPressed,
  withMicPressed,
} from "../src/lib/call-audio";

test("a kept choice reads back, anything unreadable is the defaults", () => {
  const kept = { mic: false, deafened: true, input: "mic-2", output: "spk-1", noise: "strong" as const };
  expect(callAudioOf(JSON.stringify({ ...kept, noise: "loud" })).noise).toBe("standard");
  expect(callAudioOf(JSON.stringify(kept))).toEqual(kept);
  expect(callAudioOf(null)).toEqual(CALL_AUDIO_DEFAULT);
  expect(callAudioOf("{not json")).toEqual(CALL_AUDIO_DEFAULT);
  expect(callAudioOf(JSON.stringify({ input: "", output: 3 }))).toEqual(CALL_AUDIO_DEFAULT);
});

test("deafening turns the microphone off and back as it was; the microphone pressed while deafened brings the sound back", () => {
  const on = CALL_AUDIO_DEFAULT;
  const deaf = withDeafenPressed(on);
  expect(micLive(deaf)).toBe(false);
  expect(micLive(withDeafenPressed(deaf))).toBe(true);
  const mutedThenDeaf = withDeafenPressed(withMicPressed(on));
  expect(micLive(withDeafenPressed(mutedThenDeaf))).toBe(false);
  const talking = withMicPressed(mutedThenDeaf);
  expect(talking.deafened).toBe(false);
  expect(micLive(talking)).toBe(true);
});

test("deafened, every voice is silent; otherwise only those turned down here", () => {
  expect(heardVolume("a:ada", { deafened: true, silenced: [] })).toBe(0);
  expect(heardVolume("a:ada", { deafened: false, silenced: ["a:ada"] })).toBe(0);
  expect(heardVolume("u:maya", { deafened: false, silenced: ["a:ada"] })).toBe(1);
});

test("the connection reads good, slow or poor from its round trip, nothing before one is measured", () => {
  expect(callQualityOf(null)).toBeNull();
  expect(callQualityOf(40)).toBe("good");
  expect(callQualityOf(200)).toBe("fair");
  expect(callQualityOf(450)).toBe("poor");
});

test("the round trip comes from the selected pair, else a working one", () => {
  const pair = (id: string, rtt: number, extra = {}) => ({
    type: "candidate-pair",
    id,
    currentRoundTripTime: rtt,
    ...extra,
  });
  expect(rttOfStats([{ type: "transport", selectedCandidatePairId: "b" }, pair("a", 0.5), pair("b", 0.042)])).toBe(42);
  expect(rttOfStats([pair("a", 0.08, { state: "succeeded", nominated: true })])).toBe(80);
  expect(rttOfStats([pair("a", 0.08, { state: "in-progress" })])).toBeNull();
});

test("the microphone always asks for echo cancellation and gain; suppression off drops only the noise filters", () => {
  expect(micConstraints("standard")).toEqual({
    echoCancellation: true,
    autoGainControl: true,
    noiseSuppression: true,
    voiceIsolation: true,
  });
  expect(micConstraints("off")).toMatchObject({
    echoCancellation: true,
    autoGainControl: true,
    noiseSuppression: false,
  });
});

test("a quiet headset's speech counts as speech over its own low floor; a noisy room's hum does not", () => {
  let floor = 1;
  // A quiet headset: the room at 0.004, the voice at 0.04 (under the fixed 0.08 it used to need).
  for (let i = 0; i < 100; i++) floor = followFloor(floor, i % 10 < 3 ? 0.04 : 0.004, 20);
  expect(0.04).toBeGreaterThan(speakingThreshold(floor));
  // A noisy room: its hum at 0.05 sits under the line it raises.
  let noisy = 0.05;
  for (let i = 0; i < 500; i++) noisy = followFloor(noisy, 0.05, 20);
  expect(0.05).toBeLessThan(speakingThreshold(noisy));
});

test("muted speech is said after a second and a half of talking, never for a cough, and once until I unmute", () => {
  const run = (pattern: (ms: number) => boolean, ms: number, start = MUTED_SPEECH_START, from = 0) => {
    let s = start;
    let said = -1;
    let times = 0;
    for (let t = from; t <= from + ms; t += 20) {
      const step = mutedSpeechStep(s, pattern(t - from), t);
      s = step.next;
      if (step.say && said < 0) said = t;
      if (step.say) times++;
    }
    return { s, said, times };
  };
  // A cough: 300 ms loud, then quiet.
  expect(run((t) => t < 300, 3000).said).toBe(-1);
  // Talking: loud with short gaps between words.
  const talk = run((t) => t % 500 < 400, 3000);
  expect(talk.said).toBeGreaterThanOrEqual(1500);
  expect(talk.said).toBeLessThan(2000);
  // Still muted, talking on for two minutes in a noisy room: never said again.
  expect(run((t) => t % 500 < 400, 120_000, talk.s, 13_000).times).toBe(0);
  // Unmuted and muted again: a new stretch, said once more.
  expect(run((t) => t % 500 < 400, 3000, MUTED_SPEECH_START, 200_000).times).toBe(1);
});

test("a steady loud room never reads as muted speech; talking over the room's own floor does", () => {
  // A fan or a vacuum over the old capped line, with no pause: never speech.
  expect(run((_t) => true)).toBe(0);
  // The room's hum at 0.1 sits under the line its floor sets (0.4); the speaking ring's capped line (0.08) is under it.
  let floor = 1;
  for (let i = 0; i < 500; i++) floor = followFloor(floor, 0.1, 20);
  expect(mutedSpeechLoud(0.1, floor)).toBe(false);
  expect(0.1).toBeGreaterThan(speakingThreshold(floor));
  expect(mutedSpeechLoud(0.5, floor)).toBe(true);
  function run(loud: (ms: number) => boolean) {
    let s = MUTED_SPEECH_START;
    let times = 0;
    for (let t = 0; t <= 10_000; t += 20) {
      const step = mutedSpeechStep(s, loud(t), t);
      s = step.next;
      if (step.say) times++;
    }
    return times;
  }
});

const reading = (r: Partial<LinkReading>): LinkReading => ({
  rtt: 50,
  up: { sent: 0, lost: 0 },
  down: {},
  sent: {},
  decoded: {},
  ...r,
});

test("a link reading keeps my voice's packets out and each voice's packets in apart, and maps bytes and frames", () => {
  const r = linkReading([
    { type: "media-source", id: "ms1", trackIdentifier: "cam" },
    { type: "outbound-rtp", kind: "video", mediaSourceId: "ms1", bytesSent: 1000 },
    { type: "outbound-rtp", kind: "audio", packetsSent: 90 },
    { type: "remote-inbound-rtp", kind: "audio", packetsLost: 2 },
    { type: "inbound-rtp", id: "in-bo", kind: "audio", packetsReceived: 100, packetsLost: 3 },
    { type: "inbound-rtp", id: "in-ada", kind: "audio", packetsReceived: 50, packetsLost: 0 },
    { type: "inbound-rtp", kind: "video", trackIdentifier: "bo-cam", framesDecoded: 40 },
  ]);
  expect(r).toEqual({
    rtt: null,
    up: { sent: 90, lost: 2 },
    down: { "in-bo": { received: 100, lost: 3 }, "in-ada": { received: 50, lost: 0 } },
    sent: { cam: 1000 },
    decoded: { "bo-cam": 40 },
  });
});

/** Readings 2 s apart: my voice out, two voices in, each step adding packets and losses. */
function linkSteps() {
  let w = LINK_WARNING_START;
  let prev = reading({ down: { bo: { received: 0, lost: 0 }, ada: { received: 0, lost: 0 } } });
  return (r: { up?: number; bo?: number; ada?: number; rtt?: number } = {}) => {
    const add = (v: { received: number; lost: number } | undefined, lost = 0) => ({
      received: (v?.received ?? 0) + 100 - lost,
      lost: (v?.lost ?? 0) + lost,
    });
    const now = reading({
      rtt: r.rtt ?? 50,
      up: { sent: prev.up.sent + 100, lost: prev.up.lost + (r.up ?? 0) },
      down: { bo: add(prev.down.bo, r.bo), ada: add(prev.down.ada, r.ada) },
    });
    w = linkWarningStep(w, prev, now);
    prev = now;
    return w.poor;
  };
}

test("the bad-connection warning shows after three poor readings of my own link in a row and goes after three good ones", () => {
  const step = linkSteps();
  // One lossy moment says nothing.
  expect([step({ up: 20 }), step(), step({ up: 20 }), step()]).toEqual([false, false, false, false]);
  // My voice losing on its way up, a slow round trip, every voice coming in losing alike.
  expect([step({ up: 10 }), step({ rtt: 700 }), step({ bo: 10, ada: 8 })]).toEqual([false, false, true]);
  expect([step(), step(), step()]).toEqual([true, true, false]);
});

test("someone else's bad connection never shows the warning on mine", () => {
  const step = linkSteps();
  // Bo's voice arrives broken (his side), Ada's whole: my own link is fine.
  expect([step({ bo: 30 }), step({ bo: 30 }), step({ bo: 30 }), step({ bo: 30 })]).toEqual([
    false,
    false,
    false,
    false,
  ]);
  // With one voice coming in, its loss can't be told from its sender's: no warning either.
  let w = LINK_WARNING_START;
  let prev = reading({ down: { bo: { received: 0, lost: 0 } } });
  for (let i = 1; i <= 4; i++) {
    const now = reading({ up: { sent: i * 100, lost: 0 }, down: { bo: { received: i * 70, lost: i * 30 } } });
    w = linkWarningStep(w, prev, now);
    prev = now;
  }
  expect(w.poor).toBe(false);
});

test("a track that moved nothing for readings in a row counts up; one that moves starts over", () => {
  let counts: Record<string, number> = {};
  const a = reading({ sent: { cam: 100 } });
  const b = reading({ sent: { cam: 100 } });
  const c = reading({ sent: { cam: 100 } });
  const d = reading({ sent: { cam: 500 } });
  counts = stuckStep(counts, a, b, "sent");
  counts = stuckStep(counts, b, c, "sent");
  expect(counts).toEqual({ cam: 2 });
  expect(stuckStep(counts, c, d, "sent")).toEqual({ cam: 0 });
});
