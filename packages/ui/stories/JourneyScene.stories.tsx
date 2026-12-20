import type { Meta, StoryObj } from "@storybook/react-vite";
import { JourneyScene } from "../src/components/JourneyScene";

const meta = {
  title: "Kit/Art/JourneyScene",
  component: JourneyScene,
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div style={{ width: 440, maxWidth: "100%" }}>
        <Story />
      </div>
    ),
  ],
  args: { journey: "wait" },
} satisfies Meta<typeof JourneyScene>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Waiting: Story = {};
export const Going: Story = { args: { journey: "go" } };
export const Here: Story = { args: { journey: "here" } };
export const StepStart: Story = { name: "Step, at the start", args: { journey: "go", at: 0 } };
export const StepHalf: Story = { name: "Step, halfway", args: { journey: "go", at: 0.5 } };
export const StepEnd: Story = { name: "Step, arrived", args: { journey: "go", at: 1 } };
export const Narrow: Story = {
  name: "Narrow",
  args: { journey: "go", at: 0.5 },
  decorators: [
    (Story) => (
      <div style={{ width: 280 }}>
        <Story />
      </div>
    ),
  ],
};
