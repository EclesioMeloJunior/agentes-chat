import type { Meta, StoryObj } from "@storybook/react-vite";
import { WIDGET_FORMATS } from "../src/widgets/spec";
import { WidgetGlyph } from "../src/widgets/WidgetGlyph";

const meta = {
  title: "Kit/Widgets/WidgetGlyph",
  component: WidgetGlyph,
  parameters: { layout: "centered" },
  args: { kind: "kpi" },
} satisfies Meta<typeof WidgetGlyph>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Kpi: Story = {};
export const Auto: Story = { args: { kind: "auto" } };
export const Line: Story = { args: { kind: "line" } };
export const Bars: Story = { args: { kind: "bars" } };
export const Large: Story = { args: { kind: "funnel", size: 112 } };
export const AllFormats: Story = {
  name: "All formats",
  parameters: { layout: "padded" },
  render: (args) => (
    <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "center" }}>
      {WIDGET_FORMATS.map((kind) => (
        <span key={kind} title={kind}>
          <WidgetGlyph {...args} kind={kind} size={56} />
        </span>
      ))}
    </div>
  ),
};
