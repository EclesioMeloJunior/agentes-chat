import { expect, test } from "bun:test";
import { endLanding } from "@/lib/leave";

/** A pane whose rows' animations are given by hand: each ends when its `done` is called. */
function pane(names: string[]) {
  const attrs = new Set(["data-landing"]);
  const anims = names.map((animationName) => {
    let done = () => {};
    const anim = {
      animationName,
      playState: "running",
      finished: new Promise<void>((resolve) => {
        done = () => {
          anim.playState = "finished";
          resolve();
        };
      }),
    };
    return { anim, done: () => done() };
  });
  const el = {
    getAnimations: () => anims.map((a) => a.anim).filter((a) => a.playState === "running"),
    removeAttribute: (name: string) => attrs.delete(name),
  } as unknown as HTMLElement;
  return { el, anims, landing: () => attrs.has("data-landing") };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("a landing with nothing rising ends at once", () => {
  const p = pane(["ac-skeleton-sweep"]);
  endLanding(p.el);
  expect(p.landing()).toBe(false);
});

test("a row still rising (replies that came in late) keeps the landing until its rise is over: no 6px snap", async () => {
  const p = pane(["ac-msg-enter", "ac-msg-enter", "ac-skeleton-sweep"]);
  endLanding(p.el);
  expect(p.landing()).toBe(true);
  p.anims[0]?.done();
  await tick();
  expect(p.landing()).toBe(true);
  p.anims[1]?.done();
  await tick();
  // The skeleton's endless sweep is no rise: it never holds the landing.
  expect(p.landing()).toBe(false);
});

test("a pane closed meanwhile is left alone", async () => {
  const p = pane(["ac-fade-in"]);
  const stop = endLanding(p.el);
  stop();
  p.anims[0]?.done();
  await tick();
  expect(p.landing()).toBe(true);
});
