import type { Meta, StoryObj } from "@storybook/react-vite";
import { ColorDot } from "../src/components/ColorDot";

const COLORS = ["sky", "indigo", "violet", "rose", "amber", "green", "teal", "graphite"] as const;

const meta = {
  title: "Kit/Data/ColorDot",
  component: ColorDot,
  parameters: { layout: "centered" },
  args: { color: "sky" },
} satisfies Meta<typeof ColorDot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const NoColor: Story = { name: "No color (hollow ring)", args: { color: null } };
export const CustomHex: Story = { name: "Custom hex color", args: { color: "#c2410c" } };
export const AllColors: Story = {
  name: "All agent colors",
  render: () => (
    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
      {COLORS.map((c) => (
        <ColorDot key={c} color={c} />
      ))}
      <ColorDot color={null} />
    </div>
  ),
};
export const BesideText: Story = {
  name: "Beside a long name",
  render: () => (
    <div style={{ display: "flex", gap: 6, alignItems: "center", width: 220 }}>
      <ColorDot color="rose" />
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        Acme quarterly onboarding revamp for every workspace
      </span>
    </div>
  ),
};
