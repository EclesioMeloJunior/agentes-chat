import { describe, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
// By path: the client doesn't depend on the adapters, so the package isn't linked here.
import { STREAM_LIMITS } from "../../adapters/src/machine-protocol";
import { ApiError } from "../src/api/http";
import { createHttpApi } from "../src/api/http-client";
import { type ArtifactRef, captureOf } from "../src/api/types";
import { phoneTrailOf } from "../src/browser/trail";
import { codeSessionNoticeOf, codeSessionOf, newestCodeSessionNotices } from "../src/code/meta";
import { applyCodeSessionEvent, codeKeys } from "../src/code/queries";
import type { CodeSession } from "../src/code/types";
import {
  desktopCloseState,
  TERMINAL_CAPS,
  type TerminalEnd,
  terminalCloseState,
  terminalEndParams,
} from "../src/desktop/index";
import { deviceNoticeOf, phoneCloseState, phoneScreenUrl } from "../src/lib/devices";
import { knownErrorText } from "../src/lib/errors";
import { NOTICE_KINDS, noticeView } from "../src/lib/notices";
import { applyChannelEvent, emptyStreams, runsInChannel } from "../src/realtime/streams";

/** A code session's client parts (ADR 0215 §4, §16, §18, §19): routes, words, close states and the session's marks. */

const names = { author: "Rex", agentByHandle: () => null };
const milestone = (refs: Record<string, string>) =>
  noticeView({ body: "", meta: { notice: { kind: "code_session", text: "", refs } } }, names);

describe("a session's milestone in the conversation it was opened from", () => {
  test("code_session is a notice kind, and each milestone has its line with the title and the PR's number", () => {
    expect(NOTICE_KINDS).toContain("code_session");
    const at = { sessionId: "s1", title: "Fix the login", number: "12" };
    expect(milestone({ ...at, milestone: "pr_opened" })).toEqual({
      key: "chat.notice.codeSession.prOpened",
      values: { title: "Fix the login", number: "12" },
      detail: null,
      answer: false,
    });
    expect(milestone({ ...at, milestone: "pr_merged" })?.key).toBe("chat.notice.codeSession.prMerged");
    expect(milestone({ sessionId: "s1", title: "Fix the login", milestone: "closed" })).toMatchObject({
      key: "chat.notice.codeSession.closed",
      values: { title: "Fix the login", number: "" },
    });
    // A milestone the app doesn't know yet reads as an opened PR, never as nothing.
    expect(milestone({ ...at, milestone: "renamed" })?.key).toBe("chat.notice.codeSession.prOpened");
  });

  test("codeSessionNoticeOf reads the refs, and refuses anything else", () => {
    const meta = (refs: unknown, kind = "code_session") => ({ notice: { kind, text: "", refs } });
    expect(
      codeSessionNoticeOf(meta({ sessionId: "s1", milestone: "pr_merged", title: "T", number: "7", url: "https://x" })),
    ).toEqual({ sessionId: "s1", milestone: "pr_merged", title: "T", number: "7", url: "https://x" });
    expect(codeSessionNoticeOf(meta({ sessionId: "s1", milestone: "closed" }))).toEqual({
      sessionId: "s1",
      milestone: "closed",
      title: "",
      number: null,
      url: null,
    });
    expect(codeSessionNoticeOf(meta({ sessionId: "s1", milestone: "renamed" }))).toBeNull();
    expect(codeSessionNoticeOf(meta({ milestone: "closed" }))).toBeNull();
    expect(codeSessionNoticeOf(meta({ sessionId: "s1", milestone: "closed" }, "github_event"))).toBeNull();
    expect(codeSessionNoticeOf(meta(null))).toBeNull();
    expect(codeSessionNoticeOf(null)).toBeNull();
  });

  test("newestCodeSessionNotices keeps each session's newest notice; other messages are never in it", () => {
    const notice = (id: string, sessionId: string, minute: number) => ({
      id,
      createdAt: new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString(),
      meta: { notice: { kind: "code_session", text: "", refs: { sessionId, milestone: "pr_opened" } } },
    });
    const newest = newestCodeSessionNotices([
      notice("a1", "s1", 1),
      { id: "plain", createdAt: new Date(Date.UTC(2026, 11, 1, 10, 2)).toISOString() },
      notice("b1", "s2", 3),
      notice("a2", "s1", 4),
      // Out of order: an older one read later doesn't take the card.
      notice("a0", "s1", 0),
    ]);
    expect([...newest].sort()).toEqual(["a2", "b1"]);
    expect(newestCodeSessionNotices([]).size).toBe(0);
  });

  test("a root of another conversation keeps its number; the main one's has none", () => {
    const root = (conversation?: unknown) => ({
      codeSession: { sessionId: "s1", repo: "acme/app", title: "T", ...(conversation ? { conversation } : {}) },
    });
    expect(codeSessionOf(root())).toEqual({ sessionId: "s1", repo: "acme/app", title: "T", fromChat: false });
    expect(codeSessionOf(root(2))?.conversation).toBe(2);
    for (const bad of [1, 2.5, "3", 0]) expect(codeSessionOf(root(bad))).not.toHaveProperty("conversation");
  });
});

describe("the session's refusals in the person's words", () => {
  const t = ((key: string, o?: { max?: number }) =>
    o?.max === undefined ? key : `${key} ${o.max}`) as unknown as TFunction;
  const said = (status: number, code: string, params?: Record<string, unknown>) =>
    knownErrorText(t, new ApiError(status, code, "In English", params));

  test("each code has its line; the phones' cap carries its max", () => {
    expect(said(409, "code_session.devices_full", { max: 4 })).toBe("errors.codeSession.devicesFull 4");
    expect(said(403, "code_session.device_not_allowed")).toStartWith("errors.codeSession.deviceNotAllowed");
    expect(said(404, "code_session.device_gone")).toStartWith("errors.codeSession.deviceGone");
    expect(said(403, "code_session.terminal_not_yours")).toStartWith("errors.codeSession.terminalNotYours");
    expect(said(404, "code_session.terminal_gone")).toStartWith("errors.codeSession.terminalGone");
    expect(said(409, "code_session.too_many_conversations")).toStartWith("errors.codeSession.tooManyConversations");
  });
});

describe("a terminal's end and its caps", () => {
  test("a cap the computer met says which; any other refusal for too many stays busy", () => {
    const ends: [string, TerminalEnd][] = [
      ["terminals_session_full", "sessionFull"],
      ["terminals_own_full", "ownFull"],
      ["terminals_machine_full", "machineFull"],
      ["too_many_streams", "busy"],
      ["rate_limited", "busy"],
      ["", "busy"],
    ];
    for (const [reason, end] of ends) expect(terminalCloseState(4429, reason)).toBe(end);
    // The same words on another close code mean nothing of the caps.
    expect(terminalCloseState(4502, "terminals_session_full")).not.toBe("sessionFull");
  });

  test("terminalEndParams gives each cap's max to its words, nothing to any other end", () => {
    expect(terminalEndParams("sessionFull")).toEqual({ max: 3 });
    expect(terminalEndParams("ownFull")).toEqual({ max: 3 });
    expect(terminalEndParams("machineFull")).toEqual({ max: 10 });
    for (const end of ["busy", "ended", "failed", ""]) expect(terminalEndParams(end)).toEqual({});
  });

  test("TERMINAL_CAPS mirrors the computer's own caps", () => {
    expect(TERMINAL_CAPS).toEqual({
      session: STREAM_LIMITS.terminalsPerSession,
      own: STREAM_LIMITS.terminalsPerAgent,
      computer: STREAM_LIMITS.terminalsPerMachine,
    });
  });
});

describe("a screen as many watch as it takes", () => {
  test("full only for 4429 too_many_streams, on the desktop and on a phone", () => {
    expect(desktopCloseState(4429, "too_many_streams")).toEqual({ state: "busy", retry: "later", full: true });
    expect(desktopCloseState(4429, "rate_limited")).toEqual({ state: "busy", retry: "later" });
    expect(desktopCloseState(4429)).not.toHaveProperty("full");
    expect(desktopCloseState(4502, "too_many_streams")).not.toHaveProperty("full");
    // A card's preview never waits on the screen by itself; still full.
    expect(desktopCloseState(4429, "too_many_streams", { preview: true })).toMatchObject({ full: true });

    expect(phoneCloseState(4429, "too_many_streams")).toEqual({ state: "busy", retry: "later", full: true });
    expect(phoneCloseState(4429, "rate_limited")).toEqual({ state: "busy", retry: "later" });
    expect(phoneCloseState(4429)).not.toHaveProperty("full");
    expect(phoneCloseState(4503, "too_many_streams")).not.toHaveProperty("full");
  });
});

describe("a phone in a code session", () => {
  test("its screen's socket names the session whose consent lets the person watch", () => {
    const base = "https://app.example.com";
    expect(phoneScreenUrl(base, { orgId: "o", phoneId: "p", mode: "watch", session: "s1" })).toBe(
      "wss://app.example.com/api/phone-screen?orgId=o&phoneId=p&mode=watch&session=s1",
    );
    expect(phoneScreenUrl(base, { orgId: "o", phoneId: "p", mode: "watch", text: true, session: "s 1" })).toBe(
      "wss://app.example.com/api/phone-screen?orgId=o&phoneId=p&mode=watch&text=1&session=s%201",
    );
    expect(phoneScreenUrl(base, { orgId: "o", phoneId: "p", mode: "watch", session: "" })).not.toContain("session");
  });

  test("an access request made in a session names it; any other notice has none", () => {
    const ask = (source: Record<string, unknown>) =>
      deviceNoticeOf({
        kind: "device.access_request",
        actors: [{ type: "agent", id: "a-lia" }],
        source: { requestId: "ar1", phoneId: "p1", label: "Test phone", ...source },
        latest: { title: "Rui" },
      } as never);
    expect(ask({ codeSessionId: "s1" })?.codeSessionId).toBe("s1");
    expect(ask({})?.codeSessionId).toBeNull();
    expect(ask({ codeSessionId: 7 })?.codeSessionId).toBeNull();
  });

  test("captureOf reads a recording or a screenshot with every part it needs", () => {
    const ref = (capture: unknown): ArtifactRef => ({ id: "f1", capture }) as unknown as ArtifactRef;
    expect(captureOf(ref({ kind: "video", phoneId: "p1", device: "Test phone", seconds: 42 }))).toEqual({
      kind: "video",
      phoneId: "p1",
      device: "Test phone",
      seconds: 42,
    });
    expect(captureOf(ref({ kind: "screenshot", phoneId: "p1", device: "Test phone" }))).toEqual({
      kind: "screenshot",
      phoneId: "p1",
      device: "Test phone",
    });
    // A length that isn't one is left out; the rest stays.
    for (const seconds of [-1, Number.NaN, "42", Number.POSITIVE_INFINITY])
      expect(captureOf(ref({ kind: "video", phoneId: "p1", device: "d", seconds }))).toEqual({
        kind: "video",
        phoneId: "p1",
        device: "d",
      });
    for (const bad of [
      undefined,
      null,
      "video",
      { kind: "audio", phoneId: "p1", device: "d" },
      { kind: "video", phoneId: "", device: "d" },
      { kind: "video", device: "d" },
      { kind: "video", phoneId: "p1" },
    ])
      expect(captureOf(ref(bad))).toBeNull();
  });

  test("phoneTrailOf keeps each call with its phone, and drops malformed steps", () => {
    const at = "2026-12-01T10:00:00.000Z";
    const meta = {
      phone: {
        steps: [
          { tool: "phone_tap", detail: "Sign in", at, phoneId: "p1" },
          { tool: "phone_install", at, failed: true },
          { tool: "phone_look", at, phoneId: "" },
          { tool: "phone_tap", at: "not a time" },
          { detail: "no tool", at },
          "phone_tap",
          null,
        ],
      },
      browser: { steps: [{ tool: "browser_open", at }] },
    };
    expect(phoneTrailOf(meta)).toEqual([
      { tool: "phone_tap", detail: "Sign in", at, failed: false, phoneId: "p1" },
      { tool: "phone_install", detail: null, at, failed: true },
      { tool: "phone_look", detail: null, at, failed: false },
    ]);
    expect(phoneTrailOf({ browser: meta.browser })).toEqual([]);
    expect(phoneTrailOf({ phone: { steps: "x" } })).toEqual([]);
    expect(phoneTrailOf(null)).toEqual([]);
  });

  test("a live call that reached a phone says which, from its end event", () => {
    const base = { channelId: "c1", threadId: "m1", runId: "r1", agentId: "ada" };
    type Ev = Parameters<typeof applyChannelEvent>[1];
    let s = applyChannelEvent(emptyStreams, { type: "agent.run", ...base, status: "running" } as Ev);
    s = applyChannelEvent(s, { type: "agent.tool", ...base, tool: "phone_install", toolUseId: "t1" } as Ev);
    s = applyChannelEvent(s, { type: "agent.tool", ...base, tool: null, toolUseId: "t1", phoneId: "p1" } as Ev);
    s = applyChannelEvent(s, { type: "agent.tool", ...base, tool: "phone_look", toolUseId: "t2" } as Ev);
    s = applyChannelEvent(s, { type: "agent.tool", ...base, tool: null, toolUseId: "t2", phoneId: null } as Ev);
    const calls = (runsInChannel(s, "c1")[0]?.work ?? []).filter((w) => w.kind === "call");
    expect(calls.map((w) => [w.tool, w.running, "phoneId" in w ? w.phoneId : undefined])).toEqual([
      ["phone_install", false, "p1"],
      ["phone_look", false, undefined],
    ]);
  });
});

describe("the session's routes and caches", () => {
  const session = { id: "s1", title: "Fix the login" } as CodeSession;

  test("the HTTP client's routes and methods", async () => {
    const base = "/api/app/organizations/o1/code-sessions";
    const seen: string[] = [];
    const api = createHttpApi({
      fetch: async (url: string, init: RequestInit) => {
        seen.push(`${init.method} ${url} ${init.body ?? ""}`.trim());
        const body = url.endsWith("/conversations") ? { rootId: "m2", n: 2 } : session;
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      },
    });
    expect(await api.code.addDevice("o1", "s1", "p1")).toEqual(session);
    await api.code.removeDevice("o1", "s1", "p/1");
    await api.code.terminals("o1", "s1");
    await api.code.endTerminal("o1", "s1", "t1");
    expect(await api.code.newConversation("o1", "s1")).toEqual({ rootId: "m2", n: 2 });
    await api.code.link("o1", "msg1");
    expect(seen).toEqual([
      `POST ${base}/s1/devices {"phoneId":"p1"}`,
      `DELETE ${base}/s1/devices/p%2F1`,
      `GET ${base}/s1/terminals`,
      `DELETE ${base}/s1/terminals/t1`,
      `POST ${base}/s1/conversations {}`,
      `GET ${base}/links/msg1`,
    ]);
  });

  test("the keys: a card under its session, the terminals outside it", () => {
    expect(codeKeys.link("o1", "s1", "msg1")).toEqual(["org", "o1", "code", "one", "s1", "link", "msg1"]);
    expect(codeKeys.terminals("o1", "s1")).toEqual(["org", "o1", "code", "terminals", "s1"]);
  });

  test("a session's update reads its card again, never its terminals (which would ask its computer)", () => {
    const qc = new QueryClient();
    qc.setQueryData(codeKeys.one("o1", "s1"), session);
    qc.setQueryData(codeKeys.link("o1", "s1", "msg1"), { sessionId: "s1" });
    qc.setQueryData(codeKeys.terminals("o1", "s1"), { supported: true });
    applyCodeSessionEvent(qc, "o1", { type: "code_session.updated", sessionId: "s1" });
    expect(qc.getQueryState(codeKeys.one("o1", "s1"))?.isInvalidated).toBe(true);
    expect(qc.getQueryState(codeKeys.link("o1", "s1", "msg1"))?.isInvalidated).toBe(true);
    expect(qc.getQueryState(codeKeys.terminals("o1", "s1"))?.isInvalidated).toBe(false);
  });
});
