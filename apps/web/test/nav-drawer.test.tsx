import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { act, cleanup, fireEvent, within } from "@testing-library/react";
import { COMPACT_QUERY } from "@/components/NavDrawer";
import { createFakeApi, ENG_ID, GENERAL_ID, ORG_ID, seedState } from "./fake-api";
import { renderApp, screen, settle } from "./render";

/** A phone: only the compact query matches (the rest goes to the real `matchMedia`). */
let restore: (() => void) | null = null;
function onPhone() {
  const real = window.matchMedia.bind(window);
  window.matchMedia = ((query: string) =>
    query === COMPACT_QUERY
      ? ({
          matches: true,
          media: query,
          onchange: null,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
        } as unknown as MediaQueryList)
      : real(query)) as typeof window.matchMedia;
  restore = () => {
    window.matchMedia = real;
  };
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  restore?.();
  restore = null;
});

const click = (el: Element) => act(async () => fireEvent.click(el));
const go = async (path: string) => {
  const r = await renderApp(`/org/${ORG_ID}/${path}`, { api: createFakeApi() });
  await settle(6);
  return r;
};
const nav = () => screen().getByRole("navigation", { name: "Navegação do workspace" });
const menuButton = () => screen().getAllByRole("button", { name: "Abrir menu" })[0] as HTMLElement;

describe("the sidebar on a phone (drawer)", () => {
  test("wide screens have no menu button: the sidebar is always there", async () => {
    await go(`c/${GENERAL_ID}`);
    expect(screen().queryByRole("button", { name: "Abrir menu" })).toBeNull();
    expect(nav().getAttribute("data-open")).toBe("false");
  });

  test("the menu button in the channel header opens it; Esc closes it and focus goes back", async () => {
    onPhone();
    await go(`c/${GENERAL_ID}`);
    const header = document.querySelector(".channel__header") as HTMLElement;
    const button = within(header).getByRole("button", { name: "Abrir menu" });
    expect(button.getAttribute("aria-controls")).toBe(nav().id);
    expect(button.getAttribute("aria-expanded")).toBe("false");

    button.focus();
    await click(button);
    expect(nav().getAttribute("data-open")).toBe("true");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement === nav()).toBe(true);
    // The page behind can't be reached while it's open.
    // The work area (an offline-computer notice and the page) is inert as a whole.
    const main = document.querySelector(".shell__work") as HTMLElement;
    expect(main.inert).toBe(true);

    await act(async () => {
      fireEvent.keyDown(nav(), { key: "Escape" });
    });
    expect(nav().getAttribute("data-open")).toBe("false");
    expect(main.inert).toBe(false);
    expect(document.activeElement === button).toBe(true);
  });

  test("a tap on the dimmed page closes it", async () => {
    onPhone();
    await go(`c/${GENERAL_ID}`);
    await click(menuButton());
    expect(nav().getAttribute("data-open")).toBe("true");
    await click(document.querySelector(".shell__scrim") as HTMLElement);
    expect(nav().getAttribute("data-open")).toBe("false");
    expect(document.querySelector(".shell__scrim")).toBeNull();
  });

  test("following a link closes it, and the new page has the menu in its top bar", async () => {
    onPhone();
    const { router } = await go(`c/${GENERAL_ID}`);
    await click(menuButton());
    // Docs starts closed: Drive is the icon on its header.
    await click(within(nav()).getAllByRole("link", { name: "Drive" })[0] as HTMLElement);
    await settle(6);
    expect(router.state.location.pathname).toBe(`/org/${ORG_ID}/drive`);
    expect(nav().getAttribute("data-open")).toBe("false");
    // Not a chat page: the shell's bar carries the menu, the workspace and search.
    const bar = document.querySelector(".shell__bar") as HTMLElement;
    expect(within(bar).getByRole("button", { name: "Abrir menu" })).toBeTruthy();
    expect(bar.textContent).toContain("Acme");
  });

  test("the menu button counts what waits for me behind it: the inbox's waiting items and my mentions", async () => {
    onPhone();
    const state = seedState();
    state.channels = state.channels.map((c) => (c.id === ENG_ID ? { ...c, mentionCount: 2 } : c));
    state.unreadTasks = [{ issueId: "t-1", unread: 1, mentions: 1 }];
    const api = createFakeApi(state);
    api.notifications.count = async () => ({ unread: 0, waiting: 1 });
    await renderApp(`/org/${ORG_ID}/c/${GENERAL_ID}`, { api });
    await settle(6);
    const toggle = (el: Element) => el.querySelector(".nav-toggle") as HTMLElement;
    const header = document.querySelector(".channel__header") as HTMLElement;
    const count = within(toggle(header)).getByRole("img", { name: "4 esperando por você no menu" });
    expect(count.textContent).toBe("4");

    // Every page: the shell's bar carries the same button and count.
    await click(menuButton());
    await click(within(nav()).getAllByRole("link", { name: "Drive" })[0] as HTMLElement);
    await settle(6);
    const bar = document.querySelector(".shell__bar") as HTMLElement;
    expect(within(toggle(bar)).getByRole("img").textContent).toBe("4");
  });

  test("nothing waiting: the menu button has no count", async () => {
    onPhone();
    await go("drive");
    expect(document.querySelector(".nav-toggle .ac-count")).toBeNull();
  });

  test("a link to the page already open closes it too", async () => {
    onPhone();
    await go("drive");
    await click(menuButton());
    expect(nav().getAttribute("data-open")).toBe("true");
    // Docs starts closed: Drive is the icon on its header.
    await click(within(nav()).getAllByRole("link", { name: "Drive" })[0] as HTMLElement);
    await settle();
    expect(nav().getAttribute("data-open")).toBe("false");
  });
});
