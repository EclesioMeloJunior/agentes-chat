import type { Meta, StoryObj } from "@storybook/react-vite";
import { ChartTip, DitherLine } from "../src/widgets/ChartPieces";

const rising = [4, 6, 5, 9, 12, 11, 15, 19, 18, 24, 27, 31];
const wobbly = [20, 8, 26, 12, 30, 6, 28, 10, 24, 14, 22, 18];
const label = (i: number) => `Oct ${i + 1}: $ ${rising[i]}`;

const meta = {
  title: "Kit/Charts/DitherLine",
  component: DitherLine,
  subcomponents: { ChartTip },
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div style={{ width: 420, maxWidth: "100%" }}>
        <Story />
      </div>
    ),
  ],
  args: { values: rising, color: "sky", height: 120 },
} satisfies Meta<typeof DitherLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Colors: Story = {
  render: (args) => (
    <div style={{ display: "grid", gap: 12 }}>
      {(["violet", "rose", "amber", "green", "teal", "graphite"] as const).map((color) => (
        <DitherLine key={color} {...args} color={color} values={wobbly} height={64} />
      ))}
    </div>
  ),
};
export const Bleed: Story = { args: { bleed: true, height: 64 } };
export const WithDot: Story = { name: "With end dot", args: { dot: true } };
export const Fill: Story = {
  name: "Fill its box",
  args: { fill: true, height: 80 },
  decorators: [
    (Story) => (
      <div style={{ height: 200 }}>
        <Story />
      </div>
    ),
  ],
};
export const Interactive: Story = {
  name: "Interactive (tip)",
  args: { tip: label, label: "Spend by day", dot: true },
};
export const TwoPoints: Story = { name: "Two points", args: { values: [3, 9] } };
export const OnePoint: Story = {
  name: "One point (nothing to draw)",
  args: { values: [5] },
  tags: ["renders-nothing"],
};
export const Flat: Story = { args: { values: [7, 7, 7, 7, 7, 7] } };
export const Narrow: Story = {
  name: "Narrow",
  decorators: [
    (Story) => (
      <div style={{ width: 90 }}>
        <Story />
      </div>
    ),
  ],
};
export const Tip: Story = {
  name: "ChartTip",
  render: () => (
    <div style={{ position: "relative", width: 240, height: 80 }}>
      <ChartTip tip={{ x: 120, y: 40, text: "Oct 12: $ 18,420" }} width={240} />
    </div>
  ),
};
export const TipHidden: Story = {
  name: "ChartTip hidden",
  tags: ["renders-nothing"],
  render: () => (
    <div style={{ position: "relative", width: 240, height: 80 }}>
      <ChartTip tip={null} width={240} />
    </div>
  ),
};
