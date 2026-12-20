import type { ApiClient } from "@agenteschat/client";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { fakeDashboardsOf } from "../../test/fake-api";
import { ORG_ID, screen } from "../app";
import { dialogOpen, press } from "../plays";

const meta = {
  title: "Web/Agents/Agent picker",
  parameters: {
    covers: {
      route: "/org/$orgId/dashboards/$dashboardId",
      files: ["components/agents/AgentPickerDialog.tsx"],
    },
  },
} satisfies Meta;
export default meta;

const BOARD = (api: ApiClient) =>
  fakeDashboardsOf.get(api)?.addBoard({
    id: "dash-team",
    title: "Acme today",
    audience: "workspace",
    owner: { kind: "person", id: "u-walter", name: "Walter" },
  });

const open = async () => {
  await press("Add widget");
  await dialogOpen("New widget");
  await press(/^Who looks after it:/);
  await dialogOpen("Who looks after it");
};

const NAMES = ["Bea", "Caio", "Dara", "Eli", "Fabi", "Gus"];

/** A new widget's "Who looks after it": each agent with its face, role and the connectors it reads with. */
export const WhoLooksAfterIt: StoryObj = screen(`/org/${ORG_ID}/dashboards/dash-team`, { prepare: BOARD, play: open });

/** Seven agents or more: a search field over the list. */
export const ManyAgents: StoryObj = screen(`/org/${ORG_ID}/dashboards/dash-team`, {
  state: (s) => {
    NAMES.forEach((name, i) => {
      s.agents.push({
        id: `00000000-0000-4000-8000-00000000c${String(i).padStart(3, "0")}`,
        name,
        handle: name.toLowerCase(),
        role: ["Support", "Sales", "Research"][i % 3] as string,
        instructions: "",
        model: "claude-sonnet-5-5",
        ownerUserId: "u-walter",
        hasCredential: true,
        monthlyBudgetUsd: null,
        createdAt: "2026-10-01T10:00:00.000Z",
      });
    });
    return s;
  },
  prepare: BOARD,
  play: open,
});
