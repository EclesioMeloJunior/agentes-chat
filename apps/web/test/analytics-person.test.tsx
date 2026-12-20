import { expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { type ApiClient, ApiProvider, keys, useAnalyticsPerson } from "@agenteschat/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";

test("the device's snapshot of me decides nothing about analytics: only the server's answer does", async () => {
  const { promise, resolve } = Promise.withResolvers<unknown>();
  const api = { account: { me: () => promise } } as unknown as ApiClient;
  const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 10)));
  const qc = new QueryClient();
  // Saved yesterday, where nobody is asked first.
  qc.setQueryData(keys.me, { user: { id: "u1", productAnalytics: true } } as never, {
    updatedAt: Date.now() - 86_400_000,
  });
  const { result } = renderHook(() => useAnalyticsPerson(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={qc}>
        <ApiProvider client={api}>{children}</ApiProvider>
      </QueryClientProvider>
    ),
  });
  await settle();
  expect(result.current.personId).toBeUndefined();
  resolve({ user: { id: "u1", productAnalytics: false, productAnalyticsAsk: true } });
  // A loaded runner may take longer than one tick to settle the answer.
  await waitFor(() => expect(result.current).toEqual({ personId: "u1", allows: false, unasked: true }));
  await act(async () => {
    qc.setQueryData(keys.me, null);
  });
  await waitFor(() => expect(result.current.personId).toBeNull());
});
