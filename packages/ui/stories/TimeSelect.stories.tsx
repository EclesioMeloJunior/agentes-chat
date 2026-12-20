import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { Field } from "../src/components/Field";
import { TimeSelect } from "../src/components/TimeSelect";

const meta = {
  title: "Kit/Forms/TimeSelect",
  component: TimeSelect,
  args: { value: "09:30", onChange: fn(), "aria-label": "Start time" },
  decorators: [
    (Story) => (
      <div style={{ width: 160, minHeight: 320 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TimeSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};
export const Disabled: Story = { args: { disabled: true } };
export const InvalidInField: Story = {
  name: "Invalid, inside a Field",
  render: (args) => (
    <Field label="Starts at" error="Pick a time between 00:00 and 23:59.">
      <TimeSelect {...args} value="25:99" />
    </Field>
  ),
};
export const Open: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("combobox"));
    await expect(await within(document.body).findByRole("listbox")).toBeVisible();
  },
};
export const HalfHourSteps: Story = {
  name: "Open, 30-minute steps",
  args: { step: 30, value: "17:00" },
  play: Open.play,
};
export const Typing: Story = {
  name: "Open, jumped by typed digits",
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByRole("combobox");
    await userEvent.clear(box);
    await userEvent.type(box, "14");
    await expect(await within(document.body).findByRole("listbox")).toBeVisible();
  },
};
