import { expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { desktopEn } from "../src/i18n/keys.en";
import { mountReportPanel } from "../src/report/panel";
import type { DesktopReport } from "../src/report/report";

const REPORT: DesktopReport = {
  format: 1,
  instance: null,
  source: "desktop",
  place: "computer",
  code: null,
  happenedAt: "2026-01-01T00:00:00.000Z",
  versions: {},
  install: "desktop",
  locale: "en",
  facts: {},
  logs: [],
  note: null,
  replyTo: null,
};

const buttons = (kitButtons: boolean) => {
  const host = document.body.appendChild(document.createElement("div"));
  const unmount = mountReportPanel(host, { words: desktopEn.report, report: REPORT, kitButtons, onClose: () => {} });
  const found = [...host.querySelectorAll("button")].map((b) => [
    b.textContent,
    b.className,
    b.closest(".dk-report__all") ? "sent" : "acts",
  ]);
  unmount();
  host.remove();
  return found;
};

test("in Settings the report's buttons are the app's own: Copy report with what it copies, Send the primary", () => {
  expect(buttons(true)).toEqual([
    [desktopEn.report.copy, "ac-btn", "sent"],
    [desktopEn.report.cancel, "ac-btn", "acts"],
    [desktopEn.report.send, "ac-btn ac-btn--primary", "acts"],
  ]);
});

test("on the cover, where the app's styles are not loaded, they keep the cover's own", () => {
  expect(buttons(false).map(([, className]) => className)).toEqual(["", "", "is-primary"]);
});

test("no lead, no placeholder and no '(optional)': the labels alone", () => {
  const host = document.body.appendChild(document.createElement("div"));
  const unmount = mountReportPanel(host, { words: desktopEn.report, report: REPORT, onClose: () => {} });
  expect(host.querySelector(".dk-report__lead")).toBeNull();
  expect(host.querySelector("textarea")?.placeholder).toBe("");
  expect([...host.querySelectorAll("label")].map((l) => l.textContent)).toEqual([
    "What happened?",
    "Email for a reply",
  ]);
  unmount();
  host.remove();
});
