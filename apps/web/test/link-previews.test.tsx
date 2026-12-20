import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { ApiError, type Message } from "@agenteschat/client";
import { act, cleanup, fireEvent } from "@testing-library/react";
import { createFakeApi, ENG_ID, GENERAL_ID, ORG_ID, seedState } from "./fake-api";
import { renderApp, screen, settle } from "./render";

afterEach(() => cleanup());

const PAGE = "https://example.com/relatorio-de-novembro";

/** A message in #general with a link to `PAGE`. */
const withLink: Message = {
  id: "m-link",
  channelId: GENERAL_ID,
  threadId: null,
  author: { type: "person", id: "u-walter" },
  body: `O relatório está aqui: ${PAGE}`,
  mentionedAgentIds: [],
  agentRunId: null,
  createdAt: new Date(Date.UTC(2026, 9, 1, 8, 0)).toISOString(),
};

/** The fake server's link previews, which every server with previews has. */
function previewsOf(api: ReturnType<typeof createFakeApi>) {
  if (!api.links) throw new Error("the fake server has no link previews");
  return api.links;
}

/** happy-dom's IntersectionObserver never answers: this one answers when the test brings what it watches near. */
function watchNearScreen() {
  const native = globalThis.IntersectionObserver;
  const watched = new Map<Element, IntersectionObserverCallback>();
  globalThis.IntersectionObserver = class {
    constructor(private readonly answer: IntersectionObserverCallback) {}
    observe(target: Element) {
      watched.set(target, this.answer);
    }
    unobserve(target: Element) {
      watched.delete(target);
    }
    disconnect() {
      for (const [target, answer] of watched) if (answer === this.answer) watched.delete(target);
    }
    takeRecords() {
      return [];
    }
  } as unknown as typeof IntersectionObserver;
  return {
    /** Everything watched comes near the screen. */
    near: () => {
      for (const [target, answer] of [...watched])
        answer([{ isIntersecting: true, target } as IntersectionObserverEntry], {} as IntersectionObserver);
    },
    restore: () => {
      globalThis.IntersectionObserver = native;
    },
  };
}

describe("a link's card", () => {
  test("is asked for once its message comes near the screen, not as the conversation opens", async () => {
    const state = seedState();
    state.messages = [withLink, ...state.messages];
    state.linkPreviews = {
      [PAGE]: {
        url: PAGE,
        title: "Relatório de novembro",
        description: null,
        siteName: "Example",
        image: null,
        icon: null,
      },
    };
    const api = createFakeApi(state);
    const links = previewsOf(api);
    const asked: string[] = [];
    const real = links.preview;
    links.preview = (orgId, url, messageId) => {
      asked.push(url);
      return real(orgId, url, messageId);
    };
    const screenEdge = watchNearScreen();
    try {
      await renderApp(`/org/${ORG_ID}/c/${GENERAL_ID}`, { api });
      await settle(8);
      expect(document.body.textContent).toContain("O relatório está aqui");
      expect(asked).toEqual([]);
      await act(async () => screenEdge.near());
      await settle(4);
      expect(asked).toEqual([PAGE]);
      expect(screen().getByText("Relatório de novembro")).toBeTruthy();
    } finally {
      screenEdge.restore();
    }
  });

  test("refused, it isn't asked for again each time its conversation shows again", async () => {
    const state = seedState();
    state.messages = [withLink, ...state.messages];
    const api = createFakeApi(state);
    let asked = 0;
    previewsOf(api).preview = async () => {
      asked += 1;
      throw new ApiError(500, "link_preview.failed", "No preview");
    };
    const screenEdge = watchNearScreen();
    try {
      await renderApp(`/org/${ORG_ID}/c/${GENERAL_ID}`, { api });
      await settle(8);
      await act(async () => screenEdge.near());
      await settle(4);
      expect(asked).toBe(1);
      // To another channel and back: the conversation kept in the background shows again, its rows' effects run again.
      for (const id of [ENG_ID, GENERAL_ID, ENG_ID, GENERAL_ID]) {
        const name = id === ENG_ID ? "eng" : "general";
        const [link] = screen().getAllByRole("link", { name: new RegExp(`^${name}`) });
        if (!link) throw new Error(`no link to #${name}`);
        await act(async () => fireEvent.click(link));
        await settle(4);
      }
      expect(asked).toBe(1);
    } finally {
      screenEdge.restore();
    }
  });
});
