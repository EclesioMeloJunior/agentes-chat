import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { WorkLine, WorkLineAction, WorkPlan } from "../src/components/WorkLine";

const actions = (
  <>
    <WorkLineAction onClick={fn()}>Task #42</WorkLineAction>
    <WorkLineAction danger onClick={fn()}>
      Stop
    </WorkLineAction>
  </>
);

const meta = {
  title: "Kit/Chat/WorkLine",
  component: WorkLine,
  subcomponents: { WorkLineAction, WorkPlan },
  args: { tone: "working", text: "In the background · 12 min" },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 480 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof WorkLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Working: Story = { args: { actions } };
export const Waiting: Story = {
  args: {
    tone: "waiting",
    text: "Waiting for you",
    question: "Should Ada send the Acme invoice before or after the review?",
  },
};
export const Queued: Story = { args: { tone: "queued", text: "Queued · Atlas is busy with another task" } };
export const Done: Story = {
  args: {
    tone: "done",
    text: "Done in 14 min",
    update: "Wrote the report and saved it to Drive.",
    actions: <WorkLineAction onClick={fn()}>See result</WorkLineAction>,
  },
};
export const Failed: Story = {
  args: {
    tone: "failed",
    text: "Failed after 3 min",
    update: "The Acme calendar refused the connection.",
    // Over: nothing left to stop, only the way to the task.
    actions: <WorkLineAction onClick={fn()}>Task #42</WorkLineAction>,
  },
};
export const Stopped: Story = { args: { tone: "stopped", text: "Stopped by Walter" } };
export const WithUpdate: Story = {
  name: "With an update",
  args: { update: "Read 18 of 40 files in the Acme repo.", actions },
};
export const DisabledAction: Story = {
  name: "Action disabled",
  args: {
    actions: (
      <WorkLineAction disabled onClick={fn()}>
        Stopping…
      </WorkLineAction>
    ),
  },
};
export const LongText: Story = {
  name: "Long text",
  args: {
    tone: "waiting",
    text: "Handed to Atlas · waiting on a very long review of the Acme quarterly numbers before anything else can move",
    question:
      "Ada found three different totals for the same quarter in the Acme spreadsheets and the invoices PDF. Which one should the report use, and should the other two be flagged for João to check by hand before Friday?",
    update:
      "Latest: compared 212 rows across 14 files, found 3 mismatches, and wrote down every one of them with its file name and row number.",
    actions,
  },
};
export const Plan: Story = {
  render: () => (
    <WorkPlan
      label="Agent plan"
      progress="2 of 4"
      items={[
        { key: "a", text: "Read the Acme brief", state: "done" },
        { key: "b", text: "Draft the report", state: "done" },
        { key: "c", text: "Check the totals with João", state: "doing" },
        { key: "d", text: "Send it to Walter", state: "todo" },
      ]}
    />
  ),
};
export const PlanLong: Story = {
  name: "Plan, long steps, no count",
  render: () => (
    <WorkPlan
      label="Agent plan"
      items={[
        {
          key: "a",
          text: "Compare every line of the Acme quarterly statements against the invoices that Walter exported last month",
          state: "doing",
        },
        { key: "b", text: "Averyveryveryverylongfilenamewithnospaces_final_v2_reallyfinal.xlsx", state: "todo" },
      ]}
    />
  ),
};
