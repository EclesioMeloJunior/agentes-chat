import type { Meta, StoryObj } from "@storybook/react-vite";
import { BrainIcon, BrainLogo, BrainPortrait } from "../src/components/Brain";

const meta = {
  title: "Kit/Agents/Brain",
  component: BrainPortrait,
  subcomponents: { BrainIcon, BrainLogo },
  parameters: { layout: "centered" },
  args: { kind: "claude_code", label: "Claude Code" },
} satisfies Meta<typeof BrainPortrait>;

export default meta;
type Story = StoryObj<typeof meta>;

const ROW = { display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" as const };

export const ClaudeCode: Story = { name: "Claude Code" };
export const Codex: Story = { args: { kind: "codex", label: "Codex" } };
export const AgentAlone: Story = { name: "Agent alone", args: { kind: "agent", label: "Ada thinking" } };
export const Working: Story = { args: { state: "working" } };
export const Off: Story = { args: { state: "off" } };
export const Sizes: Story = {
  parameters: { layout: "padded" },
  render: (args) => (
    <div style={ROW}>
      <BrainPortrait {...args} size={48} />
      <BrainPortrait {...args} size={96} />
      <BrainPortrait {...args} size={144} />
    </div>
  ),
};
export const States: Story = {
  parameters: { layout: "padded" },
  render: (args) => (
    <div style={ROW}>
      {(["claude_code", "codex", "agent"] as const).flatMap((kind) =>
        (["idle", "working", "off"] as const).map((state) => (
          <BrainPortrait key={`${kind}-${state}`} {...args} kind={kind} state={state} label={`${kind} ${state}`} />
        )),
      )}
    </div>
  ),
};
export const WithAgentLook: Story = {
  name: "With agent look",
  args: { kind: "codex", agent: { color: "green" }, label: "Lodi using Codex" },
};
export const Decorative: Story = { args: { label: undefined } };
export const Icons: Story = {
  parameters: { layout: "padded" },
  render: () => (
    <div style={ROW}>
      {([14, 16, 18, 20] as const).map((size) => (
        <BrainIcon key={size} kind="claude_code" size={size} label={`Claude Code ${size}`} />
      ))}
      <BrainIcon kind="codex" label="Codex" />
      <BrainIcon kind="agent" label="Agent" />
      <BrainIcon kind="codex" state="working" label="Codex working" />
      <BrainIcon kind="codex" state="off" label="Codex off" />
    </div>
  ),
};
export const Logos: Story = {
  parameters: { layout: "padded" },
  render: () => (
    <div style={ROW}>
      {(["claude_code", "codex", "cursor", "opencode", "grok", "antigravity", "devin"] as const).map((kind) => (
        <BrainLogo key={kind} kind={kind} label={kind} />
      ))}
    </div>
  ),
};
export const LogoSizes: Story = {
  name: "Logo sizes and off",
  parameters: { layout: "padded" },
  render: () => (
    <div style={ROW}>
      <BrainLogo kind="claude_code" size="xs" label="xs" />
      <BrainLogo kind="claude_code" size="sm" label="sm" />
      <BrainLogo kind="claude_code" size="tile" label="tile" />
      <BrainLogo kind="codex" size="tile" off label="Codex off" />
    </div>
  ),
};
