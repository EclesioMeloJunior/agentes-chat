import type { Meta, StoryObj } from "@storybook/react-vite";
import { Icon, type IconName, type IconTone, iconNames } from "../src/icons/Icon";

const row = { display: "flex", gap: 16, alignItems: "center" } as const;

const meta = {
  title: "Kit/Foundations/Icon",
  component: Icon,
  parameters: { layout: "centered" },
  args: { name: "link" },
} satisfies Meta<typeof Icon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Sizes: Story = {
  render: (args) => (
    <div style={row}>
      <Icon {...args} size={14} />
      <Icon {...args} size={16} />
      <Icon {...args} size={18} />
      <Icon {...args} size={20} />
    </div>
  ),
};
export const Labelled: Story = { args: { label: "Copy link" } };
export const InALine: Story = {
  name: "In a line",
  render: (args) => (
    <p style={{ margin: 0 }}>
      Share with Walter <Icon {...args} size={16} inline /> from the message menu.
    </p>
  ),
};
export const Spinner: Story = {
  render: () => (
    <div style={row}>
      <Icon name="spinner" size={14} label="Working" />
      <Icon name="spinner" size={16} label="Working" />
    </div>
  ),
};
export const UnknownName: Story = {
  name: "Unknown name",
  args: { name: "from-a-newer-server" as IconName },
};
export const Colored: Story = {
  render: (args) => (
    <div style={{ ...row, color: "var(--danger, #b42a20)" }}>
      <Icon {...args} />
      <span>Inherits the text color</span>
    </div>
  ),
};
const TONES: IconTone[] = ["faint", "muted", "ink", "ink2", "ok", "warn", "danger"];
export const Tones: Story = {
  render: (args) => (
    <div style={{ display: "grid", gap: 8 }}>
      {TONES.map((tone) => (
        <div key={tone} style={{ ...row, gap: 8 }}>
          <Icon {...args} tone={tone} />
          <Icon name="spinner" size={16} tone={tone} />
          <span>{tone}</span>
        </div>
      ))}
    </div>
  ),
};
export const AllIcons: Story = {
  name: "All icons",
  parameters: { layout: "padded" },
  render: () => (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 16 }}>
      {iconNames.map((name) => (
        <div key={name} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12 }}>
          <Icon name={name} />
          <span>{name}</span>
        </div>
      ))}
    </div>
  ),
};
