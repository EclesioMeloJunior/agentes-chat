import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { COMPACT_QUERY } from "@/components/NavDrawer";
import { ENG_ID, ORG_ID, screen } from "../app";

const meta = {
  title: "Web/Shell/Command menu",
  parameters: {
    covers: {
      route: "/org/$orgId",
      files: [
        "components/CommandMenu.tsx",
        "components/search/HeaderSearch.tsx",
        "components/search/SearchResultsPanel.tsx",
      ],
    },
  },
} satisfies Meta;
export default meta;

const path = `/org/${ORG_ID}/c/${ENG_ID}`;
const page = () => within(document.body);

const openPalette = async () => {
  window.dispatchEvent(new Event("agentes:palette"));
  return page().findByPlaceholderText("Go to, or ask an agent…", {}, { timeout: 5000 });
};

/** Opened with nothing typed: recent places and actions. */
export const Open: StoryObj = screen(path, {
  play: async () => {
    await expect(await openPalette()).toBeVisible();
  },
});

/** A query that narrows the list to an agent and the ways to ask her. */
export const Results: StoryObj = {
  ...screen(path, {
    play: async () => {
      await userEvent.type(await openPalette(), "ada");
      const [ada] = await page().findAllByRole("option", { name: /Ada/ }, { timeout: 5000 });
      await expect(ada).toBeVisible();
    },
  }),
  tags: ["narrow"],
};

/** A query nothing answers to: the list offers to ask an agent. */
export const NoResults: StoryObj = screen(path, {
  play: async () => {
    await userEvent.type(await openPalette(), "zzqx unmatched words");
    const [said] = await page().findAllByText(/zzqx unmatched words/, {}, { timeout: 5000 });
    await expect(said).toBeVisible();
  },
});
NoResults.name = "No results";

const openHeaderSearch = async () => {
  const [search] = await page().findAllByRole("button", { name: "Search" }, { timeout: 5000 });
  await userEvent.click(search as HTMLElement);
  return page().findByRole("combobox", { name: "Search" }, { timeout: 5000 });
};

/** The header's search field, focused and empty. */
export const HeaderSearchIdle: StoryObj = screen(path, {
  play: async () => {
    await expect(await openHeaderSearch()).toBeVisible();
  },
});
HeaderSearchIdle.name = "Header search idle";

/** The header's search with a query typed and the results panel open. A phone sorts them from a menu, opened here. */
export const HeaderSearchResults: StoryObj = {
  ...screen(path, {
    play: async () => {
      await userEvent.type(await openHeaderSearch(), "login{Enter}");
      const [sort] = await page().findAllByLabelText("Sort", {}, { timeout: 5000 });
      await expect(sort).toBeVisible();
      if (!window.matchMedia(COMPACT_QUERY).matches) return;
      await userEvent.click(page().getByRole("button", { name: "Sort" }));
      await expect(await page().findByRole("menu", {}, { timeout: 5000 })).toBeVisible();
    },
  }),
  tags: ["narrow"],
};
HeaderSearchResults.name = "Header search results";
