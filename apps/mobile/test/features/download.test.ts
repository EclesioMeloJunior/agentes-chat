import { afterEach, beforeEach, expect, jest, mock, test } from "bun:test";
import { saveDownload } from "../../src/features/files/download";

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

test("a slow download gives feedback, opens the exact copy once and reports cancellation quietly", async () => {
  const waiting = mock(() => {});
  const data = Promise.withResolvers<string>();
  const picker = Promise.withResolvers<boolean>();
  const prepare = mock(() => data.promise);
  const choose = mock((_uri: string) => picker.promise);
  const save = saveDownload(prepare, choose, waiting);
  jest.advanceTimersByTime(200);
  expect(waiting).not.toHaveBeenCalled();
  jest.advanceTimersByTime(400);
  expect(waiting).toHaveBeenCalledTimes(1);
  expect(choose).not.toHaveBeenCalled();
  data.resolve("file:///files/a-2/relatorio.pdf");
  await data.promise;
  expect(choose).toHaveBeenCalledWith("file:///files/a-2/relatorio.pdf");
  expect(await saveDownload(prepare, choose, waiting)).toBe(false);
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(choose).toHaveBeenCalledTimes(1);
  picker.resolve(false);
  expect(await save).toBe(false);
});

test("a failed request leaves no pending UI and a retry can save, even after a long time in Files", async () => {
  const waiting = mock(() => {});
  const choose = mock(async () => {
    jest.advanceTimersByTime(3000);
    return true;
  });
  await expect(saveDownload(() => Promise.reject(new Error("offline")), choose, waiting)).rejects.toThrow("offline");
  expect(choose).not.toHaveBeenCalled();
  await expect(
    saveDownload(
      async () => 1,
      async () => {
        throw new Error("disk");
      },
      waiting,
    ),
  ).rejects.toThrow("disk");
  expect(await saveDownload(async () => 1, choose, waiting)).toBe(true);
  jest.runAllTimers();
  expect(waiting).not.toHaveBeenCalled();
});
