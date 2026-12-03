import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { Dialog } from "@agenteschat/ui";
import { createBrowserHistory, type RouterHistory } from "@tanstack/react-router";
import { act, cleanup, render } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { SidePanel } from "@/components/SidePanel";
import { holdBackForOverlays, overlayEntries } from "@/hooks/useBackCloses";
import { useEscClose } from "@/hooks/useEscClose";

afterEach(() => cleanup());

type Blocker = Parameters<RouterHistory["block"]>[0];

/** The router's history as far as the hold sees it: the blocker it adds, and the Backs it lets through. */
function fakeHistory(entries = () => false) {
  let blocker: Blocker | null = null;
  const backs: unknown[] = [];
  const history = {
    block: (b: Blocker) => {
      blocker = b;
      return () => {
        blocker = null;
      };
    },
    back: (opts?: unknown) => backs.push(opts),
  } as unknown as RouterHistory;
  const undo = holdBackForOverlays(history, entries);
  /** A Back as the browser makes it: the router asks the blocker; when held, it steps forward again (a popstate). */
  const press = async (action: "BACK" | "FORWARD" = "BACK") => {
    const held = Boolean(await blocker?.blockerFn({ action } as never));
    if (held) await act(async () => void window.dispatchEvent(new PopStateEvent("popstate")));
    return held;
  };
  return { press, backs, undo };
}

function Nested() {
  const [outer, setOuter] = useState(true);
  const [inner, setInner] = useState(true);
  return (
    <Dialog open={outer} onOpenChange={setOuter} title="Conectar uma IA" closeLabel="Fechar">
      <Dialog open={inner} onOpenChange={setInner} title="Escolher a conta" closeLabel="Fechar">
        <p>contas</p>
      </Dialog>
    </Dialog>
  );
}

const dialog = (name: string) =>
  Array.from(document.querySelectorAll('[role="dialog"]')).find((d) => d.textContent?.includes(name)) ?? null;

test("Back closes the dialog on top, one per Back, then leaves the page once nothing is open", async () => {
  render(<Nested />);
  const { press, backs } = fakeHistory();
  expect(await press()).toBe(true);
  expect(dialog("Escolher a conta")).toBeNull();
  expect(dialog("Conectar uma IA")).not.toBeNull();
  expect(await press()).toBe(true);
  expect(dialog("Conectar uma IA")).toBeNull();
  expect(await press()).toBe(false);
  expect(backs).toHaveLength(0);
});

test("where overlays have entries of their own, a Back is never held", async () => {
  render(<Nested />);
  const { press } = fakeHistory(() => true);
  expect(await press()).toBe(false);
  expect(dialog("Escolher a conta")).not.toBeNull();
});

test("Forward is never held, nor anything once the shell is gone", async () => {
  render(<Nested />);
  const { press, undo } = fakeHistory();
  expect(await press("FORWARD")).toBe(false);
  expect(dialog("Escolher a conta")).not.toBeNull();
  undo();
  expect(await press()).toBe(false);
});

function Discard() {
  const [open, setOpen] = useState(true);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Descartar?" closeLabel="Fechar">
      <p>edits</p>
    </Dialog>
  );
}

function Pane({ inAddress, children }: { inAddress?: boolean; children?: ReactNode }) {
  const [open, setOpen] = useState(true);
  useEscClose(open ? () => setOpen(false) : undefined);
  return open ? (
    <SidePanel label="Tarefas" inAddress={inAddress} onClose={() => setOpen(false)}>
      {children}
    </SidePanel>
  ) : null;
}

test("a side pane of the page's own closes on Back; one the URL holds lets the Back through to move the URL", async () => {
  const { press } = fakeHistory();
  const own = render(<Pane />);
  expect(await press()).toBe(true);
  expect(document.querySelector(".thread-panel")).toBeNull();
  own.unmount();

  render(<Pane inAddress />);
  expect(await press()).toBe(false);
  expect(document.querySelector(".thread-panel")).not.toBeNull();
});

test("a dialog over a pane the URL holds closes first, the pane stays", async () => {
  const { press } = fakeHistory();
  render(
    <Pane inAddress>
      <Discard />
    </Pane>,
  );
  expect(await press()).toBe(true);
  expect(dialog("Descartar?")).toBeNull();
  expect(document.querySelector(".thread-panel")).not.toBeNull();
});

test("an overlay with no use for Esc doesn't trap the person: the Back goes through", async () => {
  render(
    <div role="dialog" aria-label="Aviso">
      aviso
    </div>,
  );
  const { press, backs } = fakeHistory();
  expect(await press()).toBe(true);
  expect(backs).toHaveLength(1);
  // The Back it sends again passes this hold, and only this hold: the router still asks the page's own blockers.
  expect(await press()).toBe(false);
  expect(await press()).toBe(true);
});

/**
 * A browser's history as far as `overlayEntries` sees it: a stack of entries, Backs and Forwards that land a tick
 * later as a popstate, and the router's own popstate listener after it (`routed` counts what reached the router).
 */
function browser(
  stack: { state: Record<string, unknown> | null; url: string }[] = [{ state: { __TSR_key: "page" }, url: "/a" }],
) {
  const events = new EventTarget();
  let at = stack.length - 1;
  const history = {
    get state() {
      return stack[at]?.state ?? null;
    },
    pushState(state: Record<string, unknown>, _: string, url?: string) {
      stack.splice(at + 1, stack.length, { state, url: url ?? stack[at]?.url ?? "/" });
      at += 1;
    },
    replaceState(state: Record<string, unknown>, _: string, url?: string) {
      stack[at] = { state, url: url ?? stack[at]?.url ?? "/" };
    },
    go(n: number) {
      setTimeout(() => {
        at = Math.max(0, Math.min(stack.length - 1, at + n));
        events.dispatchEvent(new Event("popstate"));
      });
    },
  };
  const win = {
    history,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  } as unknown as Window;
  const undo = overlayEntries(win, () => true);
  let routed = 0;
  events.addEventListener("popstate", () => {
    routed += 1;
  });
  const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));
  return {
    history: history as unknown as History,
    /** Each entry's address, and `*` on overlay entries. */
    entries: () => stack.map((e) => `${e.url}${e.state?.__acOverlay ? "*" : ""}`),
    at: () => at,
    routed: () => routed,
    back: async () => {
      history.go(-1);
      await tick();
    },
    forward: async () => {
      history.go(1);
      await tick();
    },
    tick,
    undo,
  };
}

function Toggle({ name }: { name: string }) {
  const [open, setOpen] = useState(true);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={name} closeLabel="Fechar">
      <p>{name}</p>
    </Dialog>
  );
}

const closeButton = (name: string) => dialog(name)?.querySelector<HTMLButtonElement>('button[aria-label="Fechar"]');

describe("on a touch screen", () => {
  let b: ReturnType<typeof browser>;
  beforeEach(() => {
    b = browser();
  });
  afterEach(() => b.undo());

  test("a dialog opens with its own entry, and a Back pops it and closes the dialog without the router", async () => {
    render(<Toggle name="Detalhes" />);
    await b.tick();
    expect(b.entries()).toEqual(["/a", "/a*"]);
    await b.back();
    expect(dialog("Detalhes")).toBeNull();
    expect(b.at()).toBe(0);
    expect(b.routed()).toBe(0);
    // Nothing open: the next Back is the router's.
    await b.back();
    expect(b.routed()).toBe(1);
  });

  test("closing it with a tap steps back over its entry, so one Back leaves the page", async () => {
    render(<Toggle name="Detalhes" />);
    await b.tick();
    await act(async () => closeButton("Detalhes")?.click());
    await b.tick();
    expect(dialog("Detalhes")).toBeNull();
    expect(b.at()).toBe(0);
    expect(b.routed()).toBe(0);
  });

  test("nested overlays get one entry each and close one per Back, the top one first", async () => {
    render(<Nested />);
    await b.tick();
    expect(b.entries()).toEqual(["/a", "/a*", "/a*"]);
    await b.back();
    expect(dialog("Escolher a conta")).toBeNull();
    expect(dialog("Conectar uma IA")).not.toBeNull();
    await b.back();
    expect(dialog("Conectar uma IA")).toBeNull();
    expect(b.routed()).toBe(0);
  });

  test("a page change while one is open lands on the page's own entry: no Back shows the same page twice", async () => {
    render(<Toggle name="Detalhes" />);
    await b.tick();
    b.history.pushState({ __TSR_key: "next" }, "", "/b");
    await b.tick();
    expect(b.entries()).toEqual(["/a", "/b", "/b*"]);
    cleanup();
    await b.tick();
    expect(b.at()).toBe(1);
    expect(b.routed()).toBe(0);
  });

  test("a dialog dropping its `?open=` as it closes writes the page's own entry", async () => {
    render(<Toggle name="Detalhes" />);
    await b.tick();
    b.history.replaceState({ __TSR_key: "page2" }, "", "/a?x");
    cleanup();
    await b.tick();
    expect(b.entries()[0]).toBe("/a?x");
    expect(b.at()).toBe(0);
    expect(b.routed()).toBe(0);
  });

  test("a write that copies the overlay entry's state leaves the page's entry unmarked", async () => {
    render(<Toggle name="Detalhes" />);
    await b.tick();
    b.history.replaceState(b.history.state, "", "/a?y");
    cleanup();
    await b.tick();
    expect(b.entries()[0]).toBe("/a?y");
    expect(b.at()).toBe(0);
  });

  test("a Forward into a closed overlay's entry steps back to the page", async () => {
    render(<Toggle name="Detalhes" />);
    await b.tick();
    await b.back();
    await b.forward();
    await b.tick();
    expect(b.at()).toBe(0);
    expect(b.routed()).toBe(0);
  });

  test("a picker's list and what the URL holds open get no entry", async () => {
    render(
      <>
        <div role="listbox" aria-label="Opções" />
        <Pane inAddress />
      </>,
    );
    await b.tick();
    expect(b.entries()).toEqual(["/a"]);
  });

  test("an overlay with no use for Esc gets no entry after its first Back, so the next one leaves", async () => {
    render(
      <div role="dialog" aria-label="Aviso">
        aviso
      </div>,
    );
    await b.tick();
    await b.back();
    expect(document.querySelector('[aria-label="Aviso"]')).not.toBeNull();
    await b.tick();
    expect(b.entries()).toEqual(["/a", "/a*"]);
    expect(b.at()).toBe(0);
    await b.back();
    expect(b.routed()).toBe(1);
  });

  test("an overlay that stays in the page (the drawer) gets its entry back the next time it opens", async () => {
    const Sheet = ({ open }: { open: boolean }) => (
      <div role="dialog" aria-label="Gaveta" data-state={open ? "open" : "closed"}>
        gaveta
      </div>
    );
    const view = render(<Sheet open />);
    await b.tick();
    // It ignores this Esc: the Back pops its entry and it stays open.
    await b.back();
    expect(b.at()).toBe(0);
    view.rerender(<Sheet open={false} />);
    await b.tick();
    view.rerender(<Sheet open />);
    await b.tick();
    expect(b.entries()).toEqual(["/a", "/a*"]);
    expect(b.at()).toBe(1);
  });
});

test("reloaded on an overlay's entry, it steps back to the page's, wherever overlays get entries or not", async () => {
  const b = browser([
    { state: { __TSR_key: "page" }, url: "/a" },
    { state: { __TSR_key: "page", __acOverlay: 1 }, url: "/a" },
  ]);
  await b.tick();
  expect(b.at()).toBe(0);
  expect(b.routed()).toBe(0);
  b.undo();
});

test("with the router's own history: its entries never reach the router, and a page change leaves none behind", async () => {
  window.history.replaceState(null, "", "/a");
  const undo = overlayEntries(window, () => true);
  const router = createBrowserHistory();
  const seen: string[] = [];
  const unsubscribe = router.subscribe(({ action }) => seen.push(action.type));
  const settle = (step?: () => void) =>
    act(async () => {
      step?.();
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    });
  try {
    render(<Toggle name="Detalhes" />);
    await settle();
    await settle(() => window.history.back());
    expect(dialog("Detalhes")).toBeNull();
    expect(seen).toEqual([]);

    cleanup();
    render(<Toggle name="Outro" />);
    await settle();
    await settle(() => router.push("/b", {}));
    expect(window.location.pathname).toBe("/b");
    cleanup();
    await settle();
    await settle(() => window.history.back());
    // One Back from the new page is the page before, as the router sees it.
    expect(window.location.pathname).toBe("/a");
    expect(seen.at(-1)).toBe("BACK");
  } finally {
    unsubscribe();
    router.destroy();
    undo();
  }
});

test("what sits inside another overlay rides on its entry", async () => {
  const b = browser();
  render(
    <div role="dialog" aria-label="Folha">
      <div role="menu" aria-label="Grupo" />
    </div>,
  );
  await b.tick();
  expect(b.entries()).toEqual(["/a", "/a*"]);
  b.undo();
});
