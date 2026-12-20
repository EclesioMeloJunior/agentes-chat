import type { Meta, StoryObj } from "@storybook/react-vite";
import { Steps } from "../src/components/Surfaces";

const meta = {
  title: "Kit/Navigation/Steps",
  component: Steps,
  args: { current: 2, total: 4, label: "Step 2 of 4 · Context" },
  decorators: [
    (Story) => (
      <div style={{ width: 360, maxWidth: "100%" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Steps>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const First: Story = { args: { current: 1, label: "Step 1 of 4 · Name" } };
export const Last: Story = { args: { current: 4, label: "Step 4 of 4 · Invite" } };
export const Many: Story = { args: { current: 7, total: 12, label: "Step 7 of 12 · Tools" } };
export const LongLabel: Story = {
  name: "Long label",
  args: { label: "Step 2 of 4 · An exceedingly long step name that goes on for far too long to fit" },
};
