import type { Meta, StoryObj } from "@storybook/react-vite";
import { Carousel } from "../src/components/Carousel";

const item = (label: string) => (
  <button
    key={label}
    type="button"
    style={{
      flex: "none",
      width: 88,
      height: 64,
      borderRadius: 12,
      border: "1px solid var(--line2)",
      background: "var(--raised)",
      color: "var(--ink)",
      font: "inherit",
    }}
  >
    {label}
  </button>
);

const names = ["Round", "Dots", "Wide", "Happy", "Sleepy", "Star", "Heart", "Spiral", "Cross", "Ring"];

const meta = {
  title: "Kit/Layout/Carousel",
  component: Carousel,
  args: { label: "Eyes", previousLabel: "Previous", nextLabel: "Next", children: names.map(item) },
  decorators: [
    (Story) => (
      <div style={{ width: 360, maxWidth: "100%" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Carousel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MoreThanFits: Story = { name: "More than fits" };
export const Fits: Story = { name: "Fits, no arrows active", args: { children: names.slice(0, 3).map(item) } };
export const OneItem: Story = { name: "One item", args: { children: item("Round") } };
export const Narrow: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 160 }}>
        <Story />
      </div>
    ),
  ],
};
