import type { TrackerBodies, TrackerCall } from "../src/protocol";

/** A clock with timers that run only when the test moves it. */
export function testClock(start = 1_000_000) {
  let t = start;
  let next = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      next++;
      timers.set(next, { at: t + ms, fn });
      return next;
    },
    clearTimer: (id: unknown) => {
      timers.delete(id as number);
    },
    /** Moves the clock, running each timer due on the way, in order. */
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        t = due[1].at;
        due[1].fn();
      }
      t = end;
    },
  };
}

export type Sent = { [C in TrackerCall]: { call: C; body: TrackerBodies[C] } }[TrackerCall];

/** A server that records each call; `answer` is what `i` gets back, `fail` makes every call fail. */
export function testServer() {
  const sent: Sent[] = [];
  const server = {
    sent,
    answer: null as unknown,
    fail: false,
    send: async <C extends TrackerCall>(call: C, body: TrackerBodies[C]) => {
      if (server.fail) throw new Error("offline");
      sent.push({ call, body: structuredClone(body) } as Sent);
      return call === "i" ? server.answer : null;
    },
    of<C extends TrackerCall>(call: C): TrackerBodies[C][] {
      return sent.filter((s) => s.call === call).map((s) => s.body as TrackerBodies[C]);
    },
  };
  return server;
}

/** Lets the promises queued so far settle. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
