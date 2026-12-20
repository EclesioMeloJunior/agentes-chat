import { afterEach, describe, expect, mock, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import type { LiveEditorProps } from "@/components/live/editor";

/**
 * Live work on the call's stage (ADR 0298): an agent in the call working in a live file puts it on the stage, the
 * people in a strip under it. The editors are stand-ins (each has its own tests) that show what the stage hands them.
 */
function EditorStub(props: LiveEditorProps) {
  return (
    <div
      data-testid="editor"
      data-kind={props.room.kind ?? ""}
      data-readonly={String(props.readOnly)}
      data-following={props.following ? props.following.user.id : ""}
      // As far from the stage's rounded edge as a real editor's toolbar keeps its first control (`--page-x`).
      style={{ padding: 24 }}
    >
      <button type="button" onClick={() => props.onStopFollowing()}>
        my own scroll
      </button>
    </div>
  );
}
mock.module("../src/components/live/spreadsheet", () => ({
  Spreadsheet: EditorStub,
  WorkbookView: () => <div data-testid="workbook" />,
}));

const { agentClientId } = await import("@agenteschat/live");
const { closeAllLiveRooms } = await import("@agenteschat/client");
const { act, cleanup, fireEvent, waitFor, within } = await import("@testing-library/react");
const { ADA_ID, createFakeApi, ENG_ID, fakeLiveOf, NOW, ORG_ID, seedState } = await import("./fake-api");
const { fakeVoiceCalls } = await import("./fakes/calls");
const { renderApp, screen, settle } = await import("./render");

afterEach(() => {
  cleanup();
  closeAllLiveRooms();
  sessionStorage.clear();
});

const click = async (el: HTMLElement) => {
  await act(async () => fireEvent.click(el));
  await settle(6);
};

/** #eng as a voice channel with Ada and João in its call, Ada working in "Previsão do 4º tri" when `working`. */
async function open(working = true) {
  const state = seedState();
  const eng = state.channels.find((c) => c.id === ENG_ID);
  if (eng) eng.voice = true;
  const api = createFakeApi(state);
  const live = fakeLiveOf.get(api);
  if (!live) throw new Error("the fake API has no live fake");
  const file = await live.addFile(ORG_ID, { kind: "spreadsheet", title: "Previsão do 4º tri" });
  state.voiceCalls = fakeVoiceCalls({
    live: [
      {
        id: "call-eng",
        channelId: ENG_ID,
        kind: "channel",
        state: "live",
        startedAt: NOW.toISOString(),
        endedAt: null,
        endReason: null,
        participants: [
          { kind: "agent", id: ADA_ID, state: "in", voice: "on" },
          { kind: "person", id: "u-joao", state: "in", voice: null },
        ],
        work: working ? { agentId: ADA_ID, fileId: file.id, kind: "spreadsheet" } : null,
      },
    ],
  });
  live.server.setPeer(file.id, agentClientId("run-1", ADA_ID), {
    user: { kind: "agent", id: ADA_ID },
    mode: "editing",
  });
  const app = await renderApp(`/org/${ORG_ID}/c/${ENG_ID}`, { api });
  await settle(6);
  await click(screen().getByRole("button", { name: "Entrar" }));
  await live.server.settle();
  await settle(6);
  return { app, file };
}

const stage = () => within(screen().getByRole("region", { name: "A chamada" }));

describe("live work on the call's stage", () => {
  test("the agent's file takes the stage, following her read-only, the people in a strip under it", async () => {
    await open();
    const work = await waitFor(() => stage().getByRole("region", { name: "Ada trabalhando em Previsão do 4º tri" }));
    await waitFor(() => expect(within(work).getByTestId("editor").dataset.following).toBe(ADA_ID));
    expect(within(work).getByTestId("editor").dataset.readonly).toBe("true");
    expect(within(work).getByText("Seguindo Ada")).toBeTruthy();
    // Everyone is a small tile in the strip under the file, after it in reading order.
    const strip = stage().getByRole("region", { name: "Pessoas na chamada" });
    expect(strip.querySelector(`[data-call-identity="a:${ADA_ID}"]`)).not.toBeNull();
    expect(strip.querySelector('[data-call-identity="u:u-joao"]')).not.toBeNull();
    expect(work.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector(".call-grid")).toBeNull();
  });

  test("Stop looks around alone, Follow goes back; Open the file opens it beside the conversation", async () => {
    await open();
    const work = await waitFor(() => stage().getByRole("region", { name: /Ada trabalhando em/ }));
    await waitFor(() => expect(within(work).getByTestId("editor").dataset.following).toBe(ADA_ID));
    await click(within(work).getByRole("button", { name: "Parar" }));
    expect(within(work).getByTestId("editor").dataset.following).toBe("");
    expect(within(work).queryByText("Seguindo Ada")).toBeNull();
    await click(within(work).getByRole("button", { name: "Seguir Ada" }));
    expect(within(work).getByTestId("editor").dataset.following).toBe(ADA_ID);
    await click(within(work).getByRole("button", { name: "Abrir o arquivo" }));
    expect(document.querySelector(".lf-sheet")).not.toBeNull();
  });

  test("no work: the tiles' grid as before", async () => {
    await open(false);
    expect(document.querySelector(".call-grid")).not.toBeNull();
    expect(document.querySelector(".call-work")).toBeNull();
  });
});
