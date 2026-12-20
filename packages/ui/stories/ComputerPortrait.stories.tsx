import type { Meta, StoryObj } from "@storybook/react-vite";
import { ComputerIcon, ComputerPortrait } from "../src/components/Computer";

const row = { display: "flex", gap: 24, alignItems: "flex-end", flexWrap: "wrap" } as const;

const meta = {
  title: "Kit/Identity/ComputerPortrait",
  component: ComputerPortrait,
  subcomponents: { ComputerIcon },
  parameters: { layout: "centered" },
  args: { kind: "mac", state: "online", label: "Walter's laptop" },
} satisfies Meta<typeof ComputerPortrait>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Online: Story = {};
export const Paused: Story = { args: { state: "paused" } };
export const Offline: Story = { args: { state: "offline" } };
export const Decorative: Story = { args: { label: undefined } };
export const Kinds: Story = {
  render: () => (
    <div style={row}>
      {(["mac", "windows", "linux", "android", "iphone"] as const).map((kind) => (
        <ComputerPortrait key={kind} kind={kind} state="online" label={kind} />
      ))}
    </div>
  ),
};
export const KindsByState: Story = {
  name: "Kinds by state",
  render: () => (
    <div style={{ display: "grid", gap: 16 }}>
      {(["online", "paused", "offline"] as const).map((state) => (
        <div key={state} style={row}>
          {(["mac", "windows", "linux", "android", "iphone"] as const).map((kind) => (
            <ComputerPortrait key={kind} kind={kind} state={state} label={`${kind} ${state}`} />
          ))}
        </div>
      ))}
    </div>
  ),
};
export const Sizes: Story = {
  render: () => (
    <div style={row}>
      {([48, 96, 144] as const).map((size) => (
        <ComputerPortrait key={size} kind="windows" state="online" size={size} label={`${size}`} />
      ))}
    </div>
  ),
};
export const Icons: Story = {
  render: () => (
    <div style={{ display: "grid", gap: 12 }}>
      {([14, 16, 18, 20] as const).map((size) => (
        <div key={size} style={{ ...row, alignItems: "center" }}>
          {(["mac", "windows", "linux"] as const).map((kind) => (
            <ComputerIcon key={kind} kind={kind} size={size} label={kind} />
          ))}
        </div>
      ))}
    </div>
  ),
};
