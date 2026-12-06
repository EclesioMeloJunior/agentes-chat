import { expect, test } from "bun:test";
import { builtCss, declarations, topLevel } from "./built-css";

test("what ships: the agent's balloon right after the block, no foot and no hairline; a number's trend runs to the card's bottom (ADR 0135 §22)", async () => {
  const css = topLevel(await builtCss());
  const last = (selector: string, property: string) =>
    declarations(css, selector)
      .filter(([p]) => p === property)
      .at(-1)?.[1];
  // The balloon: the chat's bubble tone on the card, its face inside, the card's 20 beside it.
  expect(last(".wg__say", "box-shadow")).toBeUndefined();
  expect(last(".wg__say", "padding")).toBe("0 20px 16px");
  expect(last(".wg__say", "--wg-bub")).toBe("color-mix(in srgb, var(--ink) 6%, var(--wg-bg))");
  expect(last("[data-theme=dark] .wg__say", "--wg-bub")).toBe("color-mix(in srgb, var(--ink) 10%, var(--wg-bg))");
  expect(last(".wg__saybub", "background")).toBe("var(--wg-bub)");
  expect(last(".wg__saybub", "padding")).toBe("5px 12px 5px 6px");
  expect(last(".wg__saybub", "margin")).toBe("6px 0 0");
  // Under a number its corner by the number is tight; it stays right under it, the trend (when there is one) after it.
  expect(last(".wg[data-kind=kpi] .wg__saybub", "border-top-left-radius")).toBe("4px");
  expect(last(".wg[data-kind=kpi]>.wg__body:has(+.wg__say)", "flex")).toBe("none");
  expect(["1 1 auto", "auto"]).toContain(last(".wg[data-kind=kpi]>.wg__say:not(:has(+.wg__bleed))", "flex") ?? "");
  expect(last(".wg__say:has(+.wg__bleed)", "padding-bottom")).toBe("0");
  expect(last(".wg__say:has(+.wg__bleed)", "flex")).toBeUndefined();
  // One line, the rest in "…".
  expect(last(".wg__line", "white-space")).toBe("nowrap");
  expect(last(".wg__line", "text-overflow")).toBe("ellipsis");
  // Nothing to say, a failure or a wait: at the card's bottom, no hairline over it.
  for (const foot of [".wg__rest", ".wg__foot--note"]) {
    expect(last(foot, "box-shadow")).toBeUndefined();
    expect(last(foot, "margin-top")).toBe("auto");
    expect(last(foot, "padding")).toBe("6px 20px 16px");
  }
  // A number's trend takes the card's free height (the number over it keeps its own) and reaches 6 from the bottom.
  expect(last(".wg__body:has(+.wg__bleed)", "flex")).toBe("none");
  expect(last(".wg__bleed", "margin")).toBe("12px 0 6px");
  expect(last(".wg__bleed .wk-spark", "margin")).toBe("0");
  expect(last(".wg__bleed .wk-spark", "flex")).toBe(last(".wg__bleed", "flex"));
  expect(["1 1 auto", "auto"]).toContain(last(".wg__bleed", "flex") ?? "");
});
