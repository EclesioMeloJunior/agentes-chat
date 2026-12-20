import type { Meta, StoryObj } from "@storybook/react-vite";
import { KindMark, RoleMark } from "../src/components/RoleMark";

const row = { display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" } as const;
const colors = ["indigo", "violet", "rose", "amber", "green", "teal", "graphite"] as const;
const sizes = [16, 20, 26, 28, 40, 56, 80] as const;

const meta = {
  title: "Kit/Identity/RoleMark",
  component: RoleMark,
  subcomponents: { KindMark },
  parameters: { layout: "centered" },
  args: { color: "indigo", icon: "shield" },
} satisfies Meta<typeof RoleMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Colors: Story = {
  render: () => (
    <div style={row}>
      {colors.map((color) => (
        <RoleMark key={color} color={color} icon="shield" />
      ))}
    </div>
  ),
};
export const Sizes: Story = {
  render: () => (
    <div style={row}>
      {sizes.map((size) => (
        <RoleMark key={size} color="violet" icon="key" size={size} />
      ))}
    </div>
  ),
};
export const UnknownIcon: Story = {
  name: "Unknown icon (falls back to the shield)",
  args: { icon: "not-an-icon", color: "amber" },
};
export const Kinds: Story = {
  name: "Kind marks",
  render: () => (
    <div style={row}>
      {sizes.map((size) => (
        <KindMark key={size} color="teal" icon="routines" size={size} />
      ))}
    </div>
  ),
};
