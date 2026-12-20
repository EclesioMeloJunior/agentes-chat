import type { Meta, StoryObj } from "@storybook/react-vite";
import { AgentAura } from "../src/components/Aura";

const tile = {
  position: "relative",
  width: 56,
  height: 56,
  borderRadius: 14,
  background: "var(--tray, var(--sunken))",
} as const;

const meta = {
  title: "Kit/Identity/AgentAura",
  component: AgentAura,
  parameters: { layout: "centered" },
  decorators: [
    (Story) => (
      <div style={tile}>
        <Story />
      </div>
    ),
  ],
  args: { color: "sky" },
} satisfies Meta<typeof AgentAura>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sky: Story = {};
export const NoColor: Story = { name: "No color", args: { color: undefined } };
export const Custom: Story = { name: "Custom color", args: { color: "#2f9e6b" } };
export const Palette: Story = {
  render: () => (
    <div style={{ display: "flex", gap: 16, flexWrap: "wrap", maxWidth: 360 }}>
      {(["sky", "indigo", "violet", "rose", "amber", "green", "teal", "graphite"] as const).map((color) => (
        <div key={color} style={tile}>
          <AgentAura color={color} />
        </div>
      ))}
    </div>
  ),
};
