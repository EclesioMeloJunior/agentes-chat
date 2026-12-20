import type { Meta, StoryObj } from "@storybook/react-vite";
import { FactStrip } from "../src/components/FactStrip";

const meta = {
  title: "Kit/Data/FactStrip",
  component: FactStrip,
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div style={{ width: 520, maxWidth: "100%" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    facts: [
      { key: "where", icon: "globe", label: "Where", value: "Acme repository" },
      { key: "effect", icon: "edit", label: "Effect", value: "Opens a pull request" },
      { key: "when", icon: "clock", label: "Deadline", value: "Today, 17:00" },
    ],
  },
} satisfies Meta<typeof FactStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Neutral: Story = {};
export const Tones: Story = {
  args: {
    facts: [
      { key: "a", icon: "clock", label: "Deadline", value: "Today, 17:00", tone: "waiting" },
      { key: "b", icon: "check", label: "Result", value: "Merged", tone: "done" },
      { key: "c", icon: "members", label: "Owner", value: "Walter", tone: "neutral" },
    ],
  },
};
export const NodeIcon: Story = {
  name: "Node as icon",
  args: {
    facts: [
      {
        key: "logo",
        icon: (
          <span style={{ width: 16, height: 16, borderRadius: 4, background: "#6b4fd0", display: "inline-block" }} />
        ),
        label: "Connector",
        value: "Acme CRM",
      },
      { key: "who", icon: "members", label: "Who", value: "Ada" },
    ],
  },
};
export const Single: Story = {
  args: { facts: [{ key: "one", icon: "link", label: "Link", value: "example.com/acme" }] },
};
export const Wraps: Story = {
  name: "Wraps to a second line",
  decorators: [
    (Story) => (
      <div style={{ width: 300 }}>
        <Story />
      </div>
    ),
  ],
};
export const LongText: Story = {
  name: "Long text",
  args: {
    facts: [
      {
        key: "a",
        icon: "globe",
        label: "Where",
        value:
          "https://example.com/acme/a-very-long-path/that-goes-on/and-on/and-on/and-on/and-on/and-on/and-on/and-on",
        title: "The whole address",
      },
      { key: "b", icon: "alert", label: "Effect", value: "Deletes every draft in the Acme workspace", tone: "waiting" },
    ],
  },
};
