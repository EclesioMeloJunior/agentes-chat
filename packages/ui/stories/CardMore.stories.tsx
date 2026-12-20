import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { CardMore } from "../src/components/CardMore";

const meta = {
  title: "Kit/Content/CardMore",
  component: CardMore,
  parameters: { layout: "centered" },
  args: { label: "See more", hidden: 5, hiddenLabel: "5 more", onOpen: fn() },
  decorators: [
    (Story) => (
      <div style={{ width: 280, position: "relative", minHeight: 72 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CardMore>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithCount: Story = { name: "With count" };
export const NoCount: Story = { name: "No count", args: { hidden: 0, hiddenLabel: undefined } };
export const HugeCount: Story = { name: "Huge count", args: { hidden: 12408, hiddenLabel: "12,408 more" } };
export const LongLabel: Story = {
  name: "Long label",
  args: { label: "See the whole list of Acme's open invoices", hidden: 3, hiddenLabel: "3 more" },
};
