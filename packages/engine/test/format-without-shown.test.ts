import { expect, test } from "bun:test";
import { withoutShown } from "../src/format";

test("withoutShown drops the lines that repeat a card, and only whole words of its question", () => {
  const shown = ["Ok?", "Sim", "Não"];
  expect(withoutShown("Look at this draft.\nOk?\n- Sim\n- Não\nOk? Me diz.", shown)).toBe("Look at this draft.");
});
