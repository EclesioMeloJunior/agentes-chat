import type { Meta, StoryObj } from "@storybook/react-vite";
import { SettingsPath } from "../src/components/SettingsPath";

const meta = {
  title: "Kit/Data/SettingsPath",
  component: SettingsPath,
  args: { label: "Where to find it", segments: ["Settings", "Notifications", "Acme"] },
} satisfies Meta<typeof SettingsPath>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const OneScreen: Story = { name: "One screen", args: { segments: ["Settings"] } };
export const Long: Story = {
  name: "Long names",
  decorators: [
    (Story) => (
      <div style={{ width: 280 }}>
        <Story />
      </div>
    ),
  ],
  args: {
    segments: [
      "Settings",
      "Notifications and sounds for every workspace",
      "Acme Walter João Ada Atlas Lodi",
      "Allow notifications",
    ],
  },
};
