import { afterEach, expect, jest, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { act, cleanup, render } from "@testing-library/react";
import { STAGE_TIP_MS, STAGE_TIPS, useStageTip } from "@/components/new-agent/stage-tips";

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

/** The tip the right hand says now on the first step's stage of "Criar agente". */
function Said({ on }: { on: boolean }) {
  return <p>{useStageTip(on)}</p>;
}

const wait = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

test("the right hand's tips come one at a time, round again after the last, and wait while another agent is on the stage (ADR 0164)", async () => {
  jest.useFakeTimers();
  const view = render(<Said on />);
  const said = () => view.container.textContent;
  expect(said()).toBe(STAGE_TIPS[0]);
  await wait(STAGE_TIP_MS - 1);
  expect(said()).toBe(STAGE_TIPS[0]);
  await wait(1);
  expect(said()).toBe(STAGE_TIPS[1]);
  // A starting point pointed at takes the stage: the tips wait where they were.
  view.rerender(<Said on={false} />);
  await wait(STAGE_TIP_MS * 3);
  expect(said()).toBe(STAGE_TIPS[1]);
  // Back, it goes on from there, and after the last tip the first comes again.
  view.rerender(<Said on />);
  await wait(STAGE_TIP_MS * (STAGE_TIPS.length - 1));
  expect(said()).toBe(STAGE_TIPS[0]);
});
