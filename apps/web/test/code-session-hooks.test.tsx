import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import {
  codeKeys,
  useAddCodeSessionDevice,
  useEndCodeTerminal,
  useNewCodeConversation,
  useRemoveCodeSessionDevice,
} from "@agenteschat/client";
import { act, cleanup } from "@testing-library/react";
import { codeSession, codeTerminals } from "./code-session-fixture";
import { createFakeApi, ORG_ID, seedState } from "./fake-api";
import { renderPage, settle } from "./render";

/*
 * What the session's mutations leave in the cache (ADR 0215 §4, §16, §18): a phone added or taken out writes the
 * session that comes back; a terminal closed reads the terminals again whatever the answer; a new conversation reads
 * the session again, and only the session.
 */

afterEach(cleanup);

const session = codeSession();
const ID = session.id;

type Hooks = {
  add: ReturnType<typeof useAddCodeSessionDevice>;
  remove: ReturnType<typeof useRemoveCodeSessionDevice>;
  end: ReturnType<typeof useEndCodeTerminal>;
  conversation: ReturnType<typeof useNewCodeConversation>;
};

async function mount(over: (api: ReturnType<typeof createFakeApi>) => void = () => {}) {
  const api = createFakeApi(seedState());
  over(api);
  const hooks = {} as Hooks;
  function Probe() {
    hooks.add = useAddCodeSessionDevice(ORG_ID, ID);
    hooks.remove = useRemoveCodeSessionDevice(ORG_ID, ID);
    hooks.end = useEndCodeTerminal(ORG_ID, ID);
    hooks.conversation = useNewCodeConversation(ORG_ID, ID);
    return null;
  }
  const page = await renderPage(<Probe />, { api, org: true });
  const qc = page.services.queryClient;
  // What the page had read: the session, the list, its terminals and its card in a conversation.
  qc.setQueryData(codeKeys.one(ORG_ID, ID), session);
  qc.setQueryData(codeKeys.list(ORG_ID), [session]);
  qc.setQueryData(codeKeys.terminals(ORG_ID, ID), codeTerminals());
  qc.setQueryData(codeKeys.link(ORG_ID, ID, "m-1"), { id: ID });
  const stale = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated ?? false;
  return { api, hooks, qc, stale };
}

describe("a session's mutations and the cache", () => {
  test("adding a phone writes the session that came back and reads the list again", async () => {
    const shown = codeSession({
      devices: [
        { phoneId: "p1", addedBy: { type: "person", id: "u-walter" }, at: "2026-12-01T10:00:00Z", watch: true },
      ],
    });
    const sent: unknown[][] = [];
    const { hooks, qc, stale } = await mount((api) => {
      api.code.addDevice = async (...args) => {
        sent.push(args);
        return shown;
      };
    });
    await act(async () => void (await hooks.add.mutateAsync("p1")));
    expect(sent).toEqual([[ORG_ID, ID, "p1"]]);
    expect(qc.getQueryData(codeKeys.one(ORG_ID, ID))).toEqual(shown);
    expect(stale(codeKeys.list(ORG_ID))).toBe(true);
    expect(stale(codeKeys.terminals(ORG_ID, ID))).toBe(false);
  });

  test("taking a phone out writes the session without it", async () => {
    const sent: unknown[][] = [];
    const { hooks, qc } = await mount((api) => {
      api.code.removeDevice = async (...args) => {
        sent.push(args);
        return session;
      };
    });
    await act(async () => void (await hooks.remove.mutateAsync("p1")));
    expect(sent).toEqual([[ORG_ID, ID, "p1"]]);
    expect(qc.getQueryData(codeKeys.one(ORG_ID, ID))).toEqual(session);
  });

  test("closing a terminal reads the terminals again, also when the computer refused", async () => {
    let fail = false;
    const { hooks, qc, stale } = await mount((api) => {
      api.code.endTerminal = async () => {
        if (fail) throw new Error("gone");
      };
    });
    await act(async () => void (await hooks.end.mutateAsync("t1")));
    expect(stale(codeKeys.terminals(ORG_ID, ID))).toBe(true);
    // The session itself is not read again for it.
    expect(stale(codeKeys.one(ORG_ID, ID))).toBe(false);

    qc.setQueryData(codeKeys.terminals(ORG_ID, ID), codeTerminals());
    fail = true;
    await act(async () => {
      await hooks.end.mutateAsync("t2").catch(() => {});
    });
    await settle(2);
    expect(stale(codeKeys.terminals(ORG_ID, ID))).toBe(true);
  });

  test("a new conversation reads the session again, not what hangs under it", async () => {
    const sent: unknown[][] = [];
    const { hooks, stale } = await mount((api) => {
      api.code.newConversation = async (...args) => {
        sent.push(args);
        return { rootId: "m-2", n: 2 };
      };
    });
    const made = await act(async () => hooks.conversation.mutateAsync());
    expect(sent).toEqual([[ORG_ID, ID]]);
    expect(made).toEqual({ rootId: "m-2", n: 2 });
    expect(stale(codeKeys.one(ORG_ID, ID))).toBe(true);
    expect(stale(codeKeys.link(ORG_ID, ID, "m-1"))).toBe(false);
    expect(stale(codeKeys.list(ORG_ID))).toBe(false);
  });
});
