import type { Meta, StoryObj } from "@storybook/react-vite";
import { type UsageDay, UsageDays, UsageSwatch } from "../src/components/UsageDays";

const ada = { "--part": "#5b6ee1" };
const atlas = { "--part": "#2f9e6b" };
const style = (s: Record<string, string>) => s as React.CSSProperties;

// A fixed pattern: no randomness, so the picture never changes.
const days = (count: number, ahead = 0): UsageDay[] =>
  Array.from({ length: count }, (_, i) => {
    const day = `2026-10-${String(i + 1).padStart(2, "0")}`;
    if (i >= count - ahead) return { key: day, parts: [], ahead: true };
    return {
      key: day,
      title: day,
      parts: [
        { key: "ada", value: 10 + ((i * 7) % 40), style: style(ada) },
        { key: "atlas", value: 5 + ((i * 11) % 30), style: style(atlas) },
      ],
    };
  });

const meta = {
  title: "Kit/Charts/UsageDays",
  component: UsageDays,
  subcomponents: { UsageSwatch },
  decorators: [
    (Story) => (
      <div style={{ width: 480, maxWidth: "100%" }}>
        <Story />
      </div>
    ),
  ],
  args: { label: "Usage by day in October", days: days(31) },
} satisfies Meta<typeof UsageDays>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FullMonth: Story = { name: "Full month" };
export const MonthInProgress: Story = { name: "Month in progress", args: { days: days(31, 12) } };
export const Empty: Story = { args: { days: days(31).map((d) => ({ ...d, parts: [] })) } };
export const OverTheTop: Story = {
  name: "Over 100%",
  args: { days: days(14).map((d) => ({ ...d, parts: [{ key: "ada", value: 240, style: style(ada) }] })) },
};
export const SingleDay: Story = { name: "Single day", args: { days: days(1) } };
export const WithLegend: Story = {
  name: "With legend",
  render: (args) => (
    <div style={{ display: "grid", gap: 8 }}>
      <UsageDays {...args} />
      <div style={{ display: "flex", gap: 16 }}>
        <span>
          <UsageSwatch style={style(ada)} /> Ada
        </span>
        <span>
          <UsageSwatch style={style(atlas)} /> Atlas
        </span>
      </div>
    </div>
  ),
};
