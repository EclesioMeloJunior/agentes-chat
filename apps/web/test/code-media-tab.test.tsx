import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { act, cleanup, fireEvent } from "@testing-library/react";
import { fileSaver } from "@/components/artifacts/fileSaver";
import { CodeMediaTab } from "@/components/code/CodeMediaTab";
import { createFakeApi, ORG_ID, seedState } from "./fake-api";
import { renderPage, screen, settle } from "./render";

const saved: { url: string; name: string }[] = [];
const realSave = fileSaver.save;
beforeAll(() => {
  fileSaver.save = (url, name) => {
    saved.push({ url, name });
  };
});
afterAll(() => {
  fileSaver.save = realSave;
});
afterEach(() => {
  cleanup();
  saved.length = 0;
});

const capture = { kind: "screenshot" as const, phoneId: "p1", device: "Test phone" };

describe("a phone's recording or screenshot in a session tab", () => {
  test("waits for the file, then shows the phone, when it was taken, Download and the file itself", async () => {
    const api = createFakeApi(seedState());
    const file = await api.artifacts.upload(
      ORG_ID,
      new File([new Uint8Array(64)], "screen-1.png", { type: "image/png" }),
    );
    // The file's details come only once the test lets them.
    let release = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const get = api.artifacts.get;
    api.artifacts.get = async (...args) => {
      await gate;
      return get(...args);
    };
    const { services, container } = await renderPage(<CodeMediaTab media={{ id: file.id, version: 1, capture }} />, {
      api,
      org: true,
    });
    const t = services.i18n.t;
    // While the file's details load, a quiet wait that says so.
    expect(screen().getByRole("status").textContent).toContain(t("codeSessions.files.opening"));
    release();
    await settle(4);
    expect(container.querySelector(".code-media__phone")?.textContent).toBe("Test phone");
    expect(container.querySelector(".code-fhead__n")?.textContent?.length).toBeGreaterThan(0);
    expect(container.querySelector(".code-media__body .file-view")).not.toBeNull();

    await act(async () => fireEvent.click(screen().getByRole("button", { name: t("codeSessions.media.download") })));
    await settle(2);
    // The file downloads under its own name.
    expect(saved).toHaveLength(1);
    expect(saved[0]?.name).toBe("screen-1.png");
    expect(saved[0]?.url).toBe(api.artifacts.fileUrl(ORG_ID, file.id, { version: 1 }));
  });

  test("a file that is gone says why instead", async () => {
    const api = createFakeApi(seedState());
    const { container } = await renderPage(<CodeMediaTab media={{ id: "art-missing", version: 1, capture }} />, {
      api,
      org: true,
    });
    await settle(4);
    expect(container.querySelector(".code-media")).toBeNull();
    expect(container.querySelector(".code-empty")?.textContent?.length).toBeGreaterThan(0);
    expect(screen().queryByRole("button")).toBeNull();
  });
});
