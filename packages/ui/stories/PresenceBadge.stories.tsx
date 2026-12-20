import type { Meta, StoryObj } from "@storybook/react-vite";
import { type BadgePresence, PresenceBadge } from "../src/components/PresenceBadge";

const PRESENCES: BadgePresence[] = ["online", "away", "busy", "out", "offline", "hidden", "working", "waiting"];

const meta = {
  title: "Kit/Data/PresenceBadge",
  component: PresenceBadge,
  parameters: { layout: "centered" },
  args: { presence: "online" },
} satisfies Meta<typeof PresenceBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Online: Story = {};
export const Away: Story = { args: { presence: "away" } };
export const Busy: Story = { args: { presence: "busy" } };
export const OutOfOffice: Story = { name: "Out of office", args: { presence: "out" } };
export const Offline: Story = { args: { presence: "offline" } };
export const Hidden: Story = { args: { presence: "hidden" } };
export const Working: Story = { args: { presence: "working" } };
export const Waiting: Story = { args: { presence: "waiting" } };
export const Large: Story = { args: { size: "lg" } };
export const NoRing: Story = { name: "No ring", args: { ring: false } };
export const Matrix: Story = {
  name: "Every presence, both sizes",
  render: () => (
    <div style={{ display: "grid", gridTemplateColumns: "auto auto auto auto", gap: 16, alignItems: "center" }}>
      {PRESENCES.map((p) => (
        <span key={p} style={{ display: "contents" }}>
          <span>{p}</span>
          <PresenceBadge presence={p} />
          <PresenceBadge presence={p} size="lg" />
          <PresenceBadge presence={p} ring={false} size="lg" />
        </span>
      ))}
    </div>
  ),
};
