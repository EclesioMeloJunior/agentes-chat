import { describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { AppProvider } from "../src/app";
import { DesktopStore } from "../src/control/store";
import { createFakeHost, type FakeHost } from "../src/host/fake";
import { createDesktopI18n } from "../src/i18n";
import { Settings } from "../src/layer/settings/Settings";
import { ToastProvider } from "../src/ui/Toast";
import { until } from "./until";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** This Mac, the kit's dialog, on a fake host with the site behind it. */
async function thisMac(check: (host: FakeHost) => Promise<void>) {
  const host = createFakeHost("app", "selfhost", { route: { screen: "settings" } });
  const store = new DesktopStore(host, {});
  const stop = store.start();
  const el = document.body.appendChild(document.createElement("div"));
  const root = createRoot(el);
  try {
    await act(async () =>
      root.render(
        <I18nextProvider i18n={createDesktopI18n("en", host.platform)}>
          <AppProvider host={host} store={store}>
            <ToastProvider>
              <Settings />
            </ToastProvider>
          </AppProvider>
        </I18nextProvider>,
      ),
    );
    await until(() => document.querySelector(".dk-sx__head h2 button"));
    // Radix listens for presses outside a tick after it opens.
    await act(() => new Promise((r) => setTimeout(r, 0)));
    await check(host);
  } finally {
    await act(async () => root.unmount());
    el.remove();
    stop();
    for (const runner of host.runners.values()) runner.stop();
  }
}

const pressOutside = () =>
  act(async () => {
    const scrim = document.querySelector(".ac-dialog__scrim") as HTMLElement;
    scrim.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true }));
    scrim.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
  });

describe("This Mac is the kit's dialog", () => {
  test("one frame: the kit's dialog, its sections beside the page, the one close", () =>
    thisMac(async () => {
      const dialog = document.querySelector('[role="dialog"].dk-sx') as HTMLElement;
      expect(dialog.classList.contains("ac-dialog")).toBe(true);
      expect(dialog.querySelector(".ac-dialog__sections .ac-dialog__nav")).not.toBeNull();
      expect(dialog.querySelectorAll("button.ac-close")).toHaveLength(1);
    }));

  test("a press outside closes it", () =>
    thisMac(async (host) => {
      await pressOutside();
      expect(host.layer.route).toBeNull();
    }));

  test("with a name typed and not saved, a press outside asks first; Keep editing keeps it", () =>
    thisMac(async (host) => {
      await act(async () => document.querySelector<HTMLButtonElement>(".dk-sx__head h2 button")?.click());
      const input = document.querySelector<HTMLInputElement>("#machine-name") as HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(input, "Studio Mac");
        input.dispatchEvent(new window.Event("input", { bubbles: true }));
      });
      await pressOutside();
      expect(host.layer.route).toEqual({ screen: "settings" });
      const ask = document.querySelector(".ac-discard") as HTMLElement;
      expect(ask.textContent).toContain("Discard changes?");
      const keep = [...ask.querySelectorAll("button")].find((b) => b.textContent === "Keep editing");
      await act(async () => keep?.click());
      expect(document.querySelector(".ac-discard")).toBeNull();
      expect(document.querySelector<HTMLInputElement>("#machine-name")?.value).toBe("Studio Mac");
    }));
});
