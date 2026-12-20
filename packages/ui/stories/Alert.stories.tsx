import type { Meta, StoryObj } from "@storybook/react-vite";
import { Alert } from "../src/components/Surfaces";

const meta = {
  title: "Kit/Feedback/Alert",
  component: Alert,
  args: { children: "Ada could not reach the Acme calendar." },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 480 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Alert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Danger: Story = {};
export const Neutral: Story = {
  args: { tone: "neutral", icon: "info", children: "Changes apply to new messages only." },
};
export const LongText: Story = {
  name: "Long text",
  args: {
    children:
      "The connection to https://example.com/a/very/long/unbreakable/address/that/keeps/going/and/going/forever/and/ever failed after three attempts, and nothing was saved.",
  },
};
