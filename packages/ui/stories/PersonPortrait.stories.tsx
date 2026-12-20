import type { Meta, StoryObj } from "@storybook/react-vite";
import { randomPerson } from "../src/person/engine.js";
import { PersonPortrait } from "../src/person/PersonPortrait";

const box = (size: number) => ({ width: size, height: size, flex: "none" }) as const;
const row = { display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" } as const;

const meta = {
  title: "Kit/Identity/PersonPortrait",
  component: PersonPortrait,
  parameters: { layout: "centered" },
  args: { recipe: randomPerson("Walter") },
  decorators: [
    (Story) => (
      <div style={box(96)}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PersonPortrait>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Face: Story = { args: { crop: "face" } };
export const Bust: Story = { args: { crop: "full" } };
export const OtherPeople: Story = {
  name: "Other people",
  decorators: [],
  render: () => (
    <div style={row}>
      {["Walter", "João", "Ada", "Atlas", "Lodi"].map((name) => (
        <div key={name} style={box(72)}>
          <PersonPortrait recipe={randomPerson(name)} />
        </div>
      ))}
    </div>
  ),
};
export const Sizes: Story = {
  decorators: [],
  render: () => (
    <div style={row}>
      {[24, 36, 48, 64, 96, 160].map((size) => (
        <div key={size} style={box(size)}>
          <PersonPortrait recipe={randomPerson("João")} />
        </div>
      ))}
    </div>
  ),
};
export const EmptyRecipe: Story = {
  name: "Empty recipe (defaults)",
  args: { recipe: {} },
};
