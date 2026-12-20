import { afterEach, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { keys } from "@agenteschat/client";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { useState } from "react";
import { AppProviders } from "@/app/providers";
import { AgentPanel } from "@/components/AgentPanel";
import { OrgProvider } from "@/components/org-context";
import { ADA_ID, createFakeApi, seedState } from "./fake-api";
import { makeServices, screen, settle } from "./render";

afterEach(cleanup);

test("the agent panel can close before its page arrives, and the late page stays closed", async () => {
  const state = seedState();
  const me = state.me;
  const org = me?.organizations[0];
  if (!me || !org) throw new Error("no workspace");
  const services = makeServices(createFakeApi(state));
  services.queryClient.setQueryData(keys.agents(org.id), state.agents);
  services.queryClient.setQueryData(keys.members(org.id), state.members);
  function Panel() {
    const [open, setOpen] = useState(true);
    return open && <AgentPanel agentId={ADA_ID} onTab={() => {}} onClose={() => setOpen(false)} />;
  }
  render(
    <AppProviders services={services}>
      <OrgProvider me={me} org={org}>
        <Panel />
      </OrgProvider>
    </AppProviders>,
  );
  // The directory is ready, only the page's import is pending. Close in this same turn, before it can resolve.
  const panel = within(screen().getByRole("complementary", { name: "Perfil da Ada" }));
  expect(panel.getByRole("status", { name: services.i18n.t("common.loadingPage") })).toBeTruthy();
  fireEvent.click(panel.getByRole("button", { name: "Fechar" }));
  expect(screen().queryByRole("complementary")).toBeNull();
  await settle();
  expect(screen().queryByRole("complementary")).toBeNull();
});
