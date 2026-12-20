import { expect, jest, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { STAGE_LINGER_MS, useStageLinger } from "@agenteschat/client";
import { act, renderHook } from "@testing-library/react";

const work = { agentId: "a-1", fileId: "f-1", kind: "spreadsheet" as const };
const agent = (state: string) => ({ kind: "agent", id: "a-1", state });

test("the stage keeps the agent's file a while after its presence left it, never past the agent leaving the call", () => {
  jest.useFakeTimers();
  let call = { participants: [agent("in")], work: work as typeof work | null };
  const { result, rerender } = renderHook(() => useStageLinger(call));
  expect(result.current).toEqual(work);
  // Its presence left the file: between two edits the file stays up.
  call = { ...call, work: null };
  rerender();
  expect(result.current).toEqual(work);
  // The agent left the call: the stage goes back to the tiles at once.
  call = { participants: [agent("left")], work: null };
  rerender();
  expect(result.current).toBeNull();
  // Back in, then the linger runs out.
  call = { participants: [agent("in")], work: null };
  rerender();
  expect(result.current).toEqual(work);
  act(() => jest.advanceTimersByTime(STAGE_LINGER_MS - 1000));
  expect(result.current).toEqual(work);
  act(() => jest.advanceTimersByTime(1000));
  expect(result.current).toBeNull();
  jest.useRealTimers();
});
