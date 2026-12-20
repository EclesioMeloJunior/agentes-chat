import { expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { PAGE_SCRIPT_EVENT, settlePageScript } from "../src/lib/analytics/page-script";

const SCRIPT = "https://scripts.example/analytics.js";
const scripts = () => [...document.head.querySelectorAll("script")].filter((s) => s.src === SCRIPT);

test("the page script starts on a workspace's page and is told off and on afterwards, never added twice", () => {
  const told: boolean[] = [];
  window.addEventListener(PAGE_SCRIPT_EVENT, (e) => told.push((e as CustomEvent<{ on: boolean }>).detail.on));

  // No script configured, or the person's analytics off: nothing.
  settlePageScript(null, true, true);
  settlePageScript(SCRIPT, false, true);
  // On, but not on a workspace's page yet (sign-in, an invitation's link): nothing.
  settlePageScript(SCRIPT, true, false);
  expect(scripts()).toHaveLength(0);

  settlePageScript(SCRIPT, true, true);
  expect(scripts()).toHaveLength(1);
  expect(scripts()[0]?.async).toBe(true);
  expect(told).toEqual([]);

  // Leaving the workspace's pages doesn't stop it; turning analytics off or signing out does.
  settlePageScript(SCRIPT, true, false);
  settlePageScript(SCRIPT, false, false);
  settlePageScript(SCRIPT, false, true);
  settlePageScript(SCRIPT, true, true);
  expect(told).toEqual([false, true]);
  expect(scripts()).toHaveLength(1);
});
