import type { Meta, StoryObj } from "@storybook/react-vite";
import { STICKER_MOODS } from "../src/agent/stickers";
import { AgentSticker } from "../src/components/AgentSticker";

const meta = {
  title: "Kit/Agents/AgentSticker",
  component: AgentSticker,
  parameters: { layout: "centered" },
  args: { mood: "celebrate", seed: "ada", label: "Ada celebrating" },
} satisfies Meta<typeof AgentSticker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Celebrate: Story = {};
export const Love: Story = { args: { mood: "love", label: "Ada in love" } };
export const Deal: Story = { args: { mood: "deal", label: "Ada closing a deal" } };
export const Thinking: Story = { args: { mood: "thinking", label: "Ada thinking" } };
export const Wow: Story = { args: { mood: "wow", label: "Ada amazed" } };
export const Dizzy: Story = { args: { mood: "dizzy", label: "Ada dizzy" } };
export const Wave: Story = { args: { mood: "wave", label: "Ada waving" } };
export const AllMoods: Story = {
  name: "All moods",
  parameters: { layout: "padded" },
  render: (args) => (
    <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
      {STICKER_MOODS.map((mood) => (
        <AgentSticker key={mood} {...args} mood={mood} label={`Ada: ${mood}`} />
      ))}
    </div>
  ),
};
export const Looks: Story = {
  parameters: { layout: "padded" },
  render: (args) => (
    <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
      <AgentSticker {...args} appearance={{ color: "sky" }} seed="atlas" label="Atlas" />
      <AgentSticker {...args} appearance={{ color: "green" }} seed="lodi" label="Lodi" />
      <AgentSticker {...args} appearance={{ color: "rose" }} seed="ada" label="Ada" />
    </div>
  ),
};
export const Small: Story = { args: { size: 48 } };
export const Large: Story = { args: { size: 200 } };
export const Decorative: Story = { args: { label: undefined } };
export const PlayedOnce: Story = {
  name: "Played once",
  args: { mood: "wave", playFor: 1.6, label: "Ada waving hello" },
};
