import { describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { Memory } from "@agenteschat/client";
import type { TFunction } from "i18next";
import { createI18n } from "@/i18n";
import { memorySource } from "@/pages/MemoryPage";

/*
 * Where a memory came from, under it (ADR 0215 §19): one from a code session names the session by its title, never
 * the channel its conversation lives in; one from a channel names the channel, as before.
 */

const en = createI18n("en");
const pt = createI18n("pt-BR");
const tEn = en.t.bind(en) as TFunction;
const tPt = pt.t.bind(pt) as TFunction;

const memory = (origin: Memory["origin"]): Memory =>
  ({
    id: "mem-1",
    agentId: "ag-1",
    kind: "fact",
    text: "The staging server is staging.example.com.",
    source: "Noted by the agent · Dec 1",
    origin,
  }) as Memory;

const AT = "2026-12-01T12:00:00.000Z";

describe("a memory's origin", () => {
  test("from a code session: the session by its title, in each language", () => {
    const m = memory({ by: "agent", name: null, channel: null, session: "Fix the login form", at: AT });
    expect(memorySource(tEn, "en", m)).toBe("Noted by the agent in the session “Fix the login form” · Dec 1");
    expect(memorySource(tPt, "pt-BR", m)).toContain("«Fix the login form»");
    expect(memorySource(tPt, "pt-BR", m)).not.toContain("#");
  });

  test("the session wins over a channel the server still sent", () => {
    const m = memory({ by: "person", name: "Ana", channel: "code-room", session: "Search by tag", at: AT });
    expect(memorySource(tEn, "en", m)).toBe("Written by Ana in the session “Search by tag” · Dec 1");
  });

  test("from a channel, or an older server with no session: the channel, as before", () => {
    expect(memorySource(tEn, "en", memory({ by: "agent", name: null, channel: "eng", session: null, at: AT }))).toBe(
      "Noted by the agent in #eng · Dec 1",
    );
    expect(memorySource(tEn, "en", memory({ by: "agent", name: null, channel: "eng", at: AT }))).toBe(
      "Noted by the agent in #eng · Dec 1",
    );
    expect(memorySource(tEn, "en", memory({ by: "agent", name: null, channel: null, at: AT }))).toBe(
      "Noted by the agent · Dec 1",
    );
  });
});
