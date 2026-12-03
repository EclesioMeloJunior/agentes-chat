import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { followKeyboard, keyboardShortens } from "@/lib/keyboard-viewport";

describe("keyboardShortens", () => {
  test("iOS: the page keeps its height and the visual viewport shrinks above the keyboard", () => {
    expect(keyboardShortens(844, { height: 508.4, scale: 1 }, true)).toBe(508);
  });
  test("Android and desktop: the page is as tall as the visual viewport", () => {
    expect(keyboardShortens(508, { height: 508, scale: 1 }, true)).toBeNull();
    // Browser zoom on a desktop rounds one and not the other.
    expect(keyboardShortens(813, { height: 812.72, scale: 1 }, true)).toBeNull();
  });
  test("no field holds the focus, or a pinch zoom shrank the viewport", () => {
    expect(keyboardShortens(844, { height: 508, scale: 1 }, false)).toBeNull();
    expect(keyboardShortens(844, { height: 422, scale: 2 }, true)).toBeNull();
  });
});

describe("followKeyboard", () => {
  let stop = () => {};
  afterEach(() => {
    stop();
    document.body.innerHTML = "";
  });

  const fakeViewport = (height: number) => {
    const viewport = Object.assign(new EventTarget(), { height, scale: 1 });
    Object.defineProperty(window, "visualViewport", { value: viewport, configurable: true });
    Object.defineProperty(document.documentElement, "clientHeight", { value: 844, configurable: true });
    return viewport;
  };

  test("fits the shell above the keyboard while a field has focus, and lets go when it closes", () => {
    const viewport = fakeViewport(844);
    const scrolled = spyOn(window, "scrollTo").mockImplementation(() => {});
    const shell = document.body.appendChild(document.createElement("div"));
    shell.className = "shell";
    const field = shell.appendChild(document.createElement("textarea"));
    const revealed = spyOn(field, "scrollIntoView").mockImplementation(() => {});
    stop = followKeyboard();
    const root = document.documentElement;

    viewport.dispatchEvent(new Event("resize"));
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    expect(scrolled).not.toHaveBeenCalled();

    field.focus();
    viewport.height = 500;
    viewport.dispatchEvent(new Event("resize"));
    expect(root.style.getPropertyValue("--app-h")).toBe("500px");
    expect(root.hasAttribute("data-keyboard")).toBe(true);
    expect(revealed).toHaveBeenCalledTimes(1);
    viewport.dispatchEvent(new Event("scroll"));
    expect(scrolled).toHaveBeenCalledTimes(2);
    expect(revealed).toHaveBeenCalledTimes(1);

    field.blur();
    viewport.height = 844;
    viewport.dispatchEvent(new Event("resize"));
    expect(root.style.getPropertyValue("--app-h")).toBe("");
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    expect(scrolled).toHaveBeenCalledTimes(3);

    // Down already: nothing more to undo or scroll.
    viewport.dispatchEvent(new Event("resize"));
    expect(scrolled).toHaveBeenCalledTimes(3);
    scrolled.mockRestore();
  });

  test("a field outside the shell (a thread's side panel) keeps Safari's own scroll to it", () => {
    const viewport = fakeViewport(844);
    const scrolled = spyOn(window, "scrollTo").mockImplementation(() => {});
    const shell = document.body.appendChild(document.createElement("div"));
    shell.className = "shell";
    const composer = shell.appendChild(document.createElement("textarea"));
    const reply = document.body.appendChild(document.createElement("textarea"));
    stop = followKeyboard();
    const root = document.documentElement;

    composer.focus();
    viewport.height = 500;
    viewport.dispatchEvent(new Event("resize"));
    expect(root.hasAttribute("data-keyboard")).toBe(true);
    expect(scrolled).toHaveBeenCalledTimes(1);

    // The keyboard stays up for the panel's field: the shell lets go, and the page stays where Safari put it.
    reply.focus();
    viewport.dispatchEvent(new Event("scroll"));
    expect(root.hasAttribute("data-keyboard")).toBe(false);
    viewport.dispatchEvent(new Event("scroll"));
    expect(scrolled).toHaveBeenCalledTimes(1);
    scrolled.mockRestore();
  });
});
