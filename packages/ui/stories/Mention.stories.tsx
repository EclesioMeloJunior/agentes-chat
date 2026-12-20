import type { Meta, StoryObj } from "@storybook/react-vite";
import { AGENT_COLORS } from "../src/components/AgentLook";
import { Mention } from "../src/components/Mention";

const meta = {
  title: "Kit/Chat/Mention",
  component: Mention,
  parameters: { layout: "centered" },
  args: { children: "@Walter" },
} satisfies Meta<typeof Mention>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Person: Story = {};
export const Agent: Story = { args: { tone: "violet", children: "@Ada" } };
export const AgentColors: Story = {
  name: "Every agent color",
  render: () => (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", maxWidth: 480 }}>
      {AGENT_COLORS.map((tone) => (
        <Mention key={tone} tone={tone}>
          @{tone}
        </Mention>
      ))}
      <Mention tone="#2f9e6b">@custom</Mention>
    </div>
  ),
};
export const InSentence: Story = {
  name: "In a sentence",
  render: () => (
    <p style={{ maxWidth: 360 }}>
      <Mention>@João</Mention> can you ask <Mention tone="amber">@Atlas</Mention> to check the Acme report?
    </p>
  ),
};
export const LongName: Story = {
  name: "Long name",
  args: { tone: "teal", children: "@AnExtremelyLongAgentNameThatNeverEndsAndNeverBreaksAnywhereAtAll" },
  decorators: [
    (Story) => (
      <div style={{ width: 260 }}>
        <Story />
      </div>
    ),
  ],
};
