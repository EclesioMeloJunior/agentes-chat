import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { ColorPicker } from "../src/components/ColorPicker";

const meta = {
  title: "Kit/Forms/ColorPicker",
  component: ColorPicker,
  parameters: { layout: "centered" },
  args: {
    value: "#3b82f6",
    onChange: fn(),
    onDone: fn(),
    labels: { area: "Saturation and brightness", hue: "Hue", hex: "Hex color" },
  },
  decorators: [
    (Story) => (
      <div style={{ width: 240 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ColorPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Blue: Story = {};
export const Warm: Story = { args: { value: "#f59e0b" } };
export const Gray: Story = { args: { value: "#808080" } };
export const Black: Story = { args: { value: "#000000" } };
export const White: Story = { args: { value: "#ffffff" } };
export const NotAColor: Story = { name: "Not a color", args: { value: "sky" } };
