import { expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { renderHook } from "@testing-library/react";
import { useArrived } from "@/hooks/useArrived";

test("a list's first load arrives nothing; ids gained later arrive; another workspace's list is a first load again", () => {
  let props = { ids: ["a", "b"], ready: false, scope: "org-1" };
  const { result, rerender } = renderHook((p: typeof props) => useArrived(p.ids, p.ready, p.scope), {
    initialProps: props,
  });
  expect(result.current.size).toBe(0);
  props = { ...props, ready: true };
  rerender(props);
  expect(result.current.size).toBe(0);
  props = { ...props, ids: ["a", "b", "c", "d"] };
  rerender(props);
  expect([...result.current]).toEqual([
    ["c", 0],
    ["d", 1],
  ]);

  // Switching workspaces keeps the sidebar mounted: the other workspace's rows are its list, none of them new.
  props = { ids: ["x", "y"], ready: false, scope: "org-2" };
  rerender(props);
  expect(result.current.size).toBe(0);
  props = { ...props, ready: true };
  rerender(props);
  expect(result.current.size).toBe(0);
  props = { ...props, ids: ["x", "y", "z"] };
  rerender(props);
  expect([...result.current]).toEqual([["z", 0]]);

  // Loaded already (from the cache): the switch shows its list at once, still no arrivals.
  props = { ids: ["a", "b", "c", "d"], ready: true, scope: "org-1" };
  rerender(props);
  expect(result.current.size).toBe(0);
});
