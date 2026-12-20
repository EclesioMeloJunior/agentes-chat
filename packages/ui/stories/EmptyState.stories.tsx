import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../src/components/Button";
import { EmptyState } from "../src/components/Surfaces";

const meta = {
  title: "Kit/Surfaces/EmptyState",
  component: EmptyState,
  args: {
    title: "No routines yet",
    children: "A routine asks an agent to do something on a schedule, like a Monday summary.",
    actions: <Button variant="primary">New routine</Button>,
  },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Boxed: Story = { args: { icon: "routines" } };
export const Page: Story = { args: { size: "page", agent: true, mood: "wave" } };
export const Panel: Story = {
  args: { size: "panel", agent: { color: "violet", eyes: "happy" }, mood: "celebrate", actions: undefined },
};
export const Inline: Story = {
  args: { size: "inline", title: "No channels match “zzz”", children: undefined, actions: <Button>Clear</Button> },
};
export const Sky: Story = { args: { sky: true, size: "panel" } };
export const Failed: Story = {
  name: "Error",
  args: {
    icon: "alert",
    title: "The list did not load",
    children: "The server took too long to answer.",
    actions: <Button>Try again</Button>,
  },
};
