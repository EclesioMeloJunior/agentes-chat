import type { Meta, StoryObj } from "@storybook/react-vite";
import { AutonomyPixels } from "../src/components/AutonomyPixels";

const row = { display: "flex", gap: 24, alignItems: "center", flexWrap: "wrap" } as const;

const meta = {
  title: "Kit/Agents/AutonomyPixels",
  component: AutonomyPixels,
  parameters: { layout: "centered" },
  args: { kind: "always" },
} satisfies Meta<typeof AutonomyPixels>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AsksAlways: Story = { name: "Asks always" };
export const AsksOnlyRisky: Story = { name: "Asks only what is risky", args: { kind: "low_risk_auto" } };
export const DoesNotAsk: Story = { name: "Does not ask", args: { kind: "never" } };
export const Chosen: Story = { args: { kind: "low_risk_auto", alive: true } };
export const Looks: Story = {
  render: () => (
    <div style={row}>
      <AutonomyPixels kind="always" color="rose" eyes="dots" />
      <AutonomyPixels kind="low_risk_auto" color="violet" eyes="wide" />
      <AutonomyPixels kind="never" color="amber" eyes="happy" />
      <AutonomyPixels kind="never" color="#2f9e6b" eyes="sleepy" />
    </div>
  ),
};
export const Sizes: Story = {
  render: () => (
    <div style={row}>
      {[22, 44, 66, 88].map((size) => (
        <AutonomyPixels key={size} kind="low_risk_auto" size={size} />
      ))}
    </div>
  ),
};
