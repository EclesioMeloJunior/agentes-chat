import type { Meta, StoryObj } from "@storybook/react-vite";
import { AgentSearching } from "../src/components/SearchPixels";

const meta = {
  title: "Kit/Pixels/AgentSearching",
  component: AgentSearching,
  parameters: { layout: "centered" },
} satisfies Meta<typeof AgentSearching>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const InAnEmptyList: Story = {
  name: "In an empty list",
  render: () => (
    <div style={{ display: "grid", justifyItems: "center", gap: 8, width: 260, textAlign: "center" }}>
      <AgentSearching />
      <p style={{ margin: 0 }}>Nothing found for "acme-invoices-2026". Try fewer words.</p>
    </div>
  ),
};
