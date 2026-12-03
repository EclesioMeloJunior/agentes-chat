import { expect, test } from "bun:test";
import type { NotebookPage } from "../src/api/types";
import { notebookPages } from "../src/lib/notebook";

const page = (content: string): NotebookPage => ({ content, fromOutside: false, updatedAt: null, by: null });

test("the notebook's pages: the shared one for who edits the agent, the viewer's own once it holds something", () => {
  expect(notebookPages(undefined)).toEqual([]);
  expect(notebookPages({ shared: null, mine: page("") })).toEqual([]);
  expect(notebookPages({ shared: page(""), mine: page("") }).map((p) => p.which)).toEqual(["shared"]);
  expect(notebookPages({ shared: null, mine: page("Short answers.") }).map((p) => p.which)).toEqual(["mine"]);
  expect(
    notebookPages({ shared: page("Next: the report."), mine: page("Short answers.") }).map((p) => p.which),
  ).toEqual(["shared", "mine"]);
});
