import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ENG_ID, ORG_ID, screen } from "../app";

const meta = {
  title: "Web/Work/Search",
  parameters: { covers: { route: "/org/$orgId/search", files: ["pages/SearchPage.tsx"] } },
} satisfies Meta;
export default meta;

const path = `/org/${ORG_ID}/search`;

export const Start: StoryObj = screen(path);

/** Searching inside one conversation (`?in=`). */
export const InOneChannel: StoryObj = screen(`${path}?in=${ENG_ID}`);

export const Results: StoryObj = screen(path, {
  play: async () => {
    const [box] = await within(document.body).findAllByRole("combobox", { name: "Search" }, { timeout: 5000 });
    await userEvent.type(box as HTMLElement, "deploy");
    await expect(box as HTMLElement).toHaveValue("deploy");
  },
});
