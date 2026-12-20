import type { Meta, StoryObj } from "@storybook/react-vite";
import { codeAndBold } from "../src/components/CodeWords";

/** `codeAndBold` returns text nodes: this wrapper puts them in a line so they can be shown. */
function CodeWords({ text, plain }: { text: string; plain?: string[] }) {
  return <p style={{ maxWidth: 360, margin: 0 }}>{codeAndBold(text, "cw", plain)}</p>;
}

const meta = {
  title: "Kit/Content/CodeWords",
  component: CodeWords,
  parameters: { layout: "centered" },
  args: { text: "Ada runs `bun test` before she opens a pull request." },
} satisfies Meta<typeof CodeWords>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Code: Story = {};
export const Bold: Story = { args: { text: "Only **Walter** can approve this deploy." } };
export const Mixed: Story = { args: { text: "Set **Timezone** to `America/Sao_Paulo` in `Settings`." } };
export const PlainText: Story = { name: "Plain text", args: { text: "Nothing to mark up in this sentence." } };
export const Unclosed: Story = { args: { text: "A lone `tick and **star stay as typed." } };
export const NamesAsTyped: Story = {
  name: "Names as typed",
  args: { text: "Ask **Ada** about `Atlas`.", plain: ["**Ada**"] },
};
export const LongUnbreakable: Story = {
  name: "Long unbreakable",
  args: {
    text: "Open `/srv/acme/releases/2026-10-14/current/shared/config/very-long-unbreakable-file-name-without-any-space.yaml` now.",
  },
};
