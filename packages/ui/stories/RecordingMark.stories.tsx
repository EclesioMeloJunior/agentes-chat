import type { Meta, StoryObj } from "@storybook/react-vite";
import { RecordingMark } from "../src/components/RecordingMark";

const meta = {
  title: "Kit/Calls/RecordingMark",
  component: RecordingMark,
  parameters: { layout: "padded" },
  args: { label: "Recording", time: "12:04" },
} satisfies Meta<typeof RecordingMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OnTheStage: Story = { name: "On the stage" };
export const JustStarted: Story = { name: "Just started", args: { time: "0:00" } };
export const PastAnHour: Story = { name: "Past an hour", args: { time: "1:02:37" } };
export const InABar: Story = { name: "In a bar, sm", args: { size: "sm" } };
export const DotAlone: Story = { name: "The dot alone, a sidebar row", args: { size: "dot" } };
export const LongWord: Story = { name: "A long word", args: { label: "Aufzeichnung läuft" } };
