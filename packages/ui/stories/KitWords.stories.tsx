import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Dialog, DialogBody } from "../src/components/Dialog";
import { Field, Input } from "../src/components/Field";
import { KitWords, type KitWordsValue } from "../src/components/KitWords";

const portuguese: KitWordsValue = {
  close: "Fechar",
  more: "Mais opções",
  discardChanges: "Descartar alterações?",
  discard: "Descartar",
  keepEditing: "Continuar editando",
  about: (label) => `Sobre ${label}`,
};

// The close, more and about words only reach aria labels; the discard bar is where the kit prints its words.
const unsavedDialog = (
  <Dialog open onOpenChange={() => {}} title="Monthly budget" unsaved>
    <DialogBody>
      <Field label="Limit (US$)">
        <Input defaultValue="40" />
      </Field>
    </DialogBody>
  </Dialog>
);

const meta = {
  title: "Kit/Foundations/KitWords",
  component: KitWords,
  parameters: { layout: "fullscreen" },
  args: { value: portuguese, children: null },
  render: (args) => <KitWords value={args.value}>{unsavedDialog}</KitWords>,
  play: async () => {
    await userEvent.keyboard("{Escape}");
    await expect(await within(document.body).findByRole("alert")).toBeVisible();
  },
} satisfies Meta<typeof KitWords>;

export default meta;
type Story = StoryObj<typeof meta>;

export const English: Story = {
  name: "No provider (English)",
  render: () => unsavedDialog,
};
export const Portuguese: Story = {};
export const LongWords: Story = {
  name: "Long words",
  args: {
    value: {
      ...portuguese,
      discardChanges: "Descartar todas as alterações feitas no orçamento mensal do workspace Acme?",
      discard: "Descartar as alterações",
      keepEditing: "Continuar editando o orçamento",
    },
  },
};
