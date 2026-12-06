import { expect, test } from "bun:test";
import { NotConnectedError, QueueFullError } from "./http.ts";
import { type Clock, createOutbox, LIMITS, type OutboxLimits } from "./outbox.ts";

// The send queue (ADR 0900, addendum on pacing): sends leave one at a time, a pause apart, slower while the app asks
// fast, held for a while past what reads as spam, and WhatsApp's own refusal holds them the same way.

const GROUP = "120363025246125486@g.us";
const flush = () => new Promise<void>((r) => setImmediate(r));

function fakeClock(start = 1_700_000_000_000) {
  let now = start;
  let ids = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: Clock = {
    now: () => now,
    after: (ms, fn) => {
      const id = ++ids;
      timers.set(id, { at: now + ms, fn });
      return () => timers.delete(id);
    },
  };
  /** Moves time forward, running every timer due on the way, in order, and what each send started. */
  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      await flush();
      const next = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]);
      now = Math.max(now, next[1].at);
      next[1].fn();
    }
    now = end;
    await flush();
  };
  return { clock, advance, at: () => now };
}

function setup(limits: Partial<OutboxLimits> = {}) {
  const time = fakeClock();
  const sent: { to: string; text: string; at: number }[] = [];
  let state: "open" | "closed" = "open";
  let refuse = 0;
  const outbox = createOutbox(
    {
      state: () => state,
      send: async (_id, to, text) => {
        if (refuse > 0) {
          refuse--;
          throw new Error("message iq failed (429: rate-overlimit)");
        }
        sent.push({ to, text, at: time.at() });
        return { id: `wa${sent.length}` };
      },
    },
    { ...LIMITS, ...limits },
    time.clock,
  );
  return {
    outbox,
    time,
    sent,
    close: () => {
      state = "closed";
    },
    open: () => {
      state = "open";
    },
    refuseNext: (n: number) => {
      refuse = n;
    },
  };
}

test("one send alone goes at once and answers WhatsApp's id", async () => {
  const { outbox } = setup();
  expect(await outbox.send("org", "5511999999999", "oi")).toEqual({ status: "sent", id: "wa1" });
});

test("a burst leaves one at a time, a pause apart; who waits too long is told its place and time", async () => {
  const { outbox, time, sent } = setup();
  const t0 = time.at();
  const answers = [1, 2, 3, 4, 5].map((n) => outbox.send("org", GROUP, `m${n}`));
  await time.advance(LIMITS.answerWithinMs);
  const told = await Promise.all(answers);
  // 0, 1.5, 3, 4.5, 6 s: all within the 8 s the request waits.
  expect(told.map((t) => t.status)).toEqual(["sent", "sent", "sent", "sent", "sent"]);
  expect(sent.map((s) => s.at - t0)).toEqual([0, 1_500, 3_000, 4_500, 6_000]);
  expect(sent.map((s) => s.text)).toEqual(["m1", "m2", "m3", "m4", "m5"]);
});

test("past the busy line the pause grows, and what can't go in time answers queued", async () => {
  const { outbox, time, sent } = setup();
  const answers = Array.from({ length: 9 }, (_, n) => outbox.send("org", `55119999999${10 + n}`, `m${n}`));
  await time.advance(LIMITS.answerWithinMs);
  const told = await Promise.all(answers);
  expect(told[0]).toEqual({ status: "sent", id: "wa1" });
  const last = told[8];
  expect(last).toMatchObject({ status: "queued", held: false });
  if (last?.status !== "queued") throw new Error("not queued");
  expect(last.position).toBeGreaterThan(1);
  expect(Date.parse(last.sendAfter)).toBeGreaterThan(time.at());
  // Nine asks in a minute: past six, sends go 6 s apart.
  expect((sent[1]?.at ?? 0) - (sent[0]?.at ?? 0)).toBe(LIMITS.busyGapMs);
  await time.advance(60_000);
  expect(sent).toHaveLength(9);
  expect(outbox.status("org").queued).toBe(0);
});

test("past the spam line the session is held, the messages kept, and held longer when it happens again", async () => {
  const { outbox, time, sent } = setup();
  const burst = (from: number) =>
    Array.from({ length: LIMITS.abusePerMinute + 1 }, (_, n) => outbox.send("org", `5511988${from + n}`, "promo"));
  const first = burst(100000);
  await time.advance(LIMITS.answerWithinMs);
  const told = await Promise.all(first);
  expect(told.at(-1)).toMatchObject({ status: "queued", held: true });
  const held = outbox.status("org");
  expect(held.heldUntil).not.toBeNull();
  const sentBefore = sent.length;
  await time.advance(LIMITS.holdMs[0] ?? 0);
  // Nothing left while held; every message was kept and goes after it.
  expect(sent.filter((s) => s.at < Date.parse(held.heldUntil ?? "")).length).toBe(sentBefore);
  await time.advance(10 * 60_000);
  expect(sent).toHaveLength(LIMITS.abusePerMinute + 1);

  // Again within two hours: the next hold is longer.
  burst(200000);
  await time.advance(1);
  const again = Date.parse(outbox.status("org").heldUntil ?? "") - time.at();
  expect(again).toBeGreaterThan((LIMITS.holdMs[0] ?? 0) + 60_000);
  expect(again).toBeLessThanOrEqual(LIMITS.holdMs[1] ?? 0);
});

test("too many to one chat in a minute is held too", async () => {
  const { outbox, time } = setup();
  for (let n = 0; n <= LIMITS.abuseSameChatPerMinute; n++) void outbox.send("org", GROUP, `m${n}`);
  await time.advance(1);
  expect(outbox.status("org").heldUntil).not.toBeNull();
  // Another workspace is paced on its own.
  expect(await outbox.send("other", GROUP, "oi")).toMatchObject({ status: "sent" });
});

test("WhatsApp's own refusal holds the session and keeps the message at the head", async () => {
  const { outbox, time, sent, refuseNext } = setup();
  refuseNext(1);
  const answer = outbox.send("org", GROUP, "first");
  void outbox.send("org", GROUP, "second");
  await time.advance(LIMITS.answerWithinMs);
  expect(await answer).toMatchObject({ status: "queued", position: 1, held: true });
  expect(sent).toHaveLength(0);
  await time.advance((LIMITS.holdMs[0] ?? 0) + 30_000);
  expect(sent.map((s) => s.text)).toEqual(["first", "second"]);
});

test("a closed session keeps its queue until it opens again; an unlinked one is refused at once", async () => {
  const s = setup();
  s.close();
  await expect(s.outbox.send("org", GROUP, "oi")).rejects.toBeInstanceOf(NotConnectedError);
  s.open();
  void s.outbox.send("org", GROUP, "a");
  void s.outbox.send("org", GROUP, "b");
  await s.time.advance(1);
  // The phone drops before "b"'s turn: it waits.
  s.close();
  await s.time.advance(60_000);
  expect(s.sent.map((m) => m.text)).toEqual(["a"]);
  s.open();
  await s.time.advance(LIMITS.notOpenRetryMs);
  expect(s.sent.map((m) => m.text)).toEqual(["a", "b"]);
});

test("a full queue says so with a time to wait, and a logout forgets the queue", async () => {
  const { outbox } = setup({ queueMax: 2 });
  // The first is still on its way when the next two ask: the queue holds two.
  const kept = [outbox.send("org", GROUP, "a"), outbox.send("org", GROUP, "b").catch((e: unknown) => e)];
  const full = await outbox.send("org", GROUP, "c").catch((e: unknown) => e);
  expect(full).toBeInstanceOf(QueueFullError);
  expect((full as QueueFullError).retryAfter).toBeGreaterThan(0);
  outbox.drop("org");
  expect(outbox.status("org").queued).toBe(0);
  // Whoever still waited is told the session is gone.
  expect(await kept[1]).toBeInstanceOf(NotConnectedError);
});

test("what waits past its age, the phone away, is dropped", async () => {
  const s = setup({ maxAgeMs: 60_000 });
  for (const text of ["m1", "m2", "m3"]) void s.outbox.send("org", GROUP, text);
  await s.time.advance(1);
  s.close();
  await s.time.advance(70_000);
  expect(s.outbox.status("org").queued).toBe(0);
  s.open();
  await s.time.advance(60_000);
  expect(s.sent.map((m) => m.text)).toEqual(["m1"]);
});
