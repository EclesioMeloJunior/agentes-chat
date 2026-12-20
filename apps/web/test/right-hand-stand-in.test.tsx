import { expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { Message } from "@agenteschat/client";
import { act, cleanup, within } from "@testing-library/react";
import { ADA_ID, ATLAS_ID, createFakeApi, LODI_ID, ORG_ID, seedDm, seedState, withRightHand } from "./fake-api";
import { renderApp, screen, settle, showIn } from "./render";

/*
 * ADR 0137 §7, amended 2026-11-15: Lodi answers with another AI while its plan can't, with one quiet line under the
 * reply and "See accounts"; the dialog that picks its AI dims the plans it can't think with, each with why. No Lodi-only
 * button to give it a computer.
 */

const LINE = "The Claude Max account needs a computer, so I answered with the workspace's API key (billed by use).";

test("the stand-in line under Lodi's reply: a quiet pill with See accounts, Lodi shown ready, no no-AI card", async () => {
  const state = withRightHand(
    seedState({
      aiStatus: {
        any: true,
        agents: [
          { agentId: LODI_ID, state: "ready" },
          { agentId: ADA_ID, state: "ready" },
          { agentId: ATLAS_ID, state: "ready" },
        ],
      } as never,
    }),
  );
  seedDm(state, { type: "agent", id: LODI_ID });
  const DM = `dm-${LODI_ID}`;
  const at = (ago: number) => new Date(Date.now() - ago).toISOString();
  const said = (id: string, author: Message["author"], body: string, ago: number, meta?: Message["meta"]) =>
    ({
      id,
      channelId: DM,
      threadId: null,
      author,
      body,
      mentionedAgentIds: [],
      createdAt: at(ago),
      meta,
    }) as unknown as Message;
  state.messages.push(
    said(
      "m-ask",
      { type: "person", id: "u-walter" },
      "Can you get Ada and Atlas started on the launch checklist?",
      90_000,
    ),
    said(
      "m-reply",
      { type: "agent", id: LODI_ID },
      "Sure. Ada takes the checklist, Atlas the release notes. I'll tell you here when both are done.",
      60_000,
    ),
    said("m-line", { type: "agent", id: LODI_ID }, LINE, 59_000, {
      bodyCode: "right_hand_stand_in",
      bodyParams: { via: "Acme OpenAI", plan: "Claude Max", why: "needsComputer", viaKind: "key" },
      noAi: {
        agentId: LODI_ID,
        forUserId: "u-walter",
        reason: "no_computer",
        intent: "task",
        standIn: { via: "Acme OpenAI", plan: "Claude Max", why: "needsComputer", viaKind: "key" },
        runId: "r-1",
      },
    }),
  );
  const r = await renderApp(`/org/${ORG_ID}/dm/agent/${LODI_ID}`, { api: createFakeApi(state) });
  await settle(8);
  await act(async () => r.sockets.last().open());
  await settle(3);
  await showIn(r.services, "en");
  const pill = document.querySelector(".noai-standin");
  expect(pill?.textContent).toContain(LINE);
  // Neutral, never the waiting request's look, and its words once (no message text above it).
  expect(pill?.classList.contains("ac-eventpill--waiting")).toBe(false);
  // (The sidebar's row shows the DM's last message under Lodi's name: that is the list's, not the conversation's.)
  expect(
    screen()
      .getAllByText(LINE)
      .filter((el) => !el.closest("#app-nav")),
  ).toHaveLength(1);
  expect(within(pill as HTMLElement).getByRole("button", { name: "See accounts" })).toBeTruthy();
  expect(document.querySelector(".noai-banner")).toBeNull();
  expect(screen().queryByText(/Give Lodi a computer/)).toBeNull();
  cleanup();
});
