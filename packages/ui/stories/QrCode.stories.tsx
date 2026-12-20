import type { Meta, StoryObj } from "@storybook/react-vite";
import { QrCode } from "../src/components/QrCode";

const meta = {
  title: "Kit/Content/QrCode",
  component: QrCode,
  parameters: { layout: "centered" },
  decorators: [
    (Story) => (
      <div style={{ width: 200 }}>
        <Story />
      </div>
    ),
  ],
  args: { text: "https://example.com/pair/ABCD-1234", label: "Pair this computer" },
} satisfies Meta<typeof QrCode>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Short: Story = {};
export const LongText: Story = {
  name: "Long text",
  args: { text: `https://example.com/pair/${"ABCD1234".repeat(20)}?workspace=acme&agent=ada` },
};
export const OnDark: Story = {
  name: "On a dark surface",
  decorators: [
    (Story) => (
      <div style={{ padding: 16, background: "#111" }}>
        <Story />
      </div>
    ),
  ],
};
