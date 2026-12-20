import type { Meta, StoryObj } from "@storybook/react-vite";
import { Meter } from "../src/components/Surfaces";

const meta = {
  title: "Kit/Feedback/Meter",
  component: Meter,
  args: { value: 12.4, max: 40, label: "Budget used this month" },
  decorators: [
    (Story) => (
      <div style={{ width: 360, maxWidth: "100%" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Meter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Empty: Story = { args: { value: 0 } };
export const Sliver: Story = { name: "Under one percent", args: { value: 0.1, max: 100 } };
export const Full: Story = { args: { value: 40 } };
export const OverBudget: Story = { name: "Over budget", args: { value: 55 } };
export const NoLimit: Story = { name: "Max zero", args: { value: 5, max: 0 } };
export const WithMarks: Story = { name: "With marks", args: { value: 34, marks: [80, 100] } };
export const WithPart: Story = { name: "With one agent's part", args: { value: 24, part: 9 } };
export const Segments: Story = {
  args: {
    value: 30,
    segments: [
      { key: "ada", value: 14, deep: "#3b4cc0", light: "#8c9cf0" },
      { key: "atlas", value: 10, deep: "#1f7a52", light: "#6fcf9f" },
      { key: "lodi", value: 6, deep: "#b45309", light: "#f0b36a" },
    ],
  },
};
export const OwnColour: Story = {
  name: "In one agent's colours",
  args: { value: 67, max: 100, fill: { deep: "#3b4cc0", light: "#8c9cf0" } },
};
export const Small: Story = { name: "Small, in a row of plan meters", args: { value: 2.74, max: 100, size: "sm" } };
