import type { Meta, StoryObj } from "@storybook/react-vite";
import { AGENT_COLORS } from "../src/components/AgentLook";
import { PixelSpinner } from "../src/components/PixelSpinner";

const row = { display: "flex", gap: 24, alignItems: "center", flexWrap: "wrap" } as const;

const meta = {
  title: "Kit/Status/PixelSpinner",
  component: PixelSpinner,
  parameters: { layout: "centered" },
  args: { size: 24 },
} satisfies Meta<typeof PixelSpinner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Neutral: Story = {};
export const Sizes: Story = {
  render: () => (
    <div style={row}>
      {([14, 16, 24, 32] as const).map((size) => (
        <PixelSpinner key={size} size={size} />
      ))}
    </div>
  ),
};
export const AgentColors: Story = {
  name: "Agent colors",
  render: () => (
    <div style={row}>
      {AGENT_COLORS.map((color) => (
        <PixelSpinner key={color} size={32} color={color} />
      ))}
      <PixelSpinner size={32} color="#2f9e6b" />
    </div>
  ),
};
export const Named: Story = { args: { label: "Ada is working", color: "violet" } };
export const InText: Story = {
  name: "Beside text",
  render: () => (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center", color: "var(--muted, #666)" }}>
      <PixelSpinner size={14} /> Atlas is reading the Acme thread
    </span>
  ),
};
