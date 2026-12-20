import { expect, test } from "bun:test";
import { catalogModelOf, estimatedPriceRow, isKnownModel, MODEL_CATALOG, pricedModelOf } from "../src/catalog";

/*
 * `catalogModelOf` cuts a closing `[…]` by index instead of `/\[[^\]]*\]$/`, which backtracks on a long run of `[`
 * (the name may come from a computer). The cut must be the pattern's on every name.
 */

/** What the pattern did. */
const byPattern = (model: string) => {
  const base = model.replace(/\[[^\]]*\]$/, "").replace(/-\d{8}$/, "");
  return base && isKnownModel(base) ? base : null;
};

test("a closing [...] is cut as the pattern cut it, on every short mix of brackets", () => {
  const letters = ["[", "]", "x"];
  const suffixes = [""];
  for (let length = 1; length <= 6; length++) {
    for (const s of suffixes.filter((x) => x.length === length - 1)) for (const c of letters) suffixes.push(s + c);
  }
  for (const prefix of ["claude-opus-5-5", "gemini-4-neon", "claude-opus-5-5-20261001", ""]) {
    for (const suffix of suffixes) {
      const model = prefix + suffix;
      expect([model, catalogModelOf(model)]).toEqual([model, byPattern(model)]);
    }
  }
  expect(catalogModelOf("claude-opus-5-5[1m]")).toBe("claude-opus-5-5");
  expect(catalogModelOf(null)).toBeNull();
});

test("a long run of [ is read at once", () => {
  const started = performance.now();
  expect(catalogModelOf(`[${"[".repeat(100_000)}`)).toBeNull();
  expect(catalogModelOf(`claude-opus-5-5${"[".repeat(100_000)}]`)).toBe("claude-opus-5-5");
  expect(performance.now() - started).toBeLessThan(500);
});

test("a model newer than the catalog is priced by its family's newest row, then its tier's, then its maker's dearest", () => {
  expect(pricedModelOf("claude-haiku-6")).toEqual({ id: "claude-haiku-5-5", estimated: true });
  expect(pricedModelOf("claude-fable-6")).toEqual({ id: "claude-fable-5-2", estimated: true });
  expect(estimatedPriceRow("gpt-7-sol")).toBe("gpt-6.2-sol");
  expect(estimatedPriceRow("gpt-7-astra")).toBe("gpt-6.3-astra");
  expect(estimatedPriceRow("gpt-7-mini")).toBe("gpt-6-luna");
  expect(estimatedPriceRow("o5-nano")).toBe("gpt-6-luna");
  expect(estimatedPriceRow("gemini-4-flash-lite")).toBe("gemini-3.5-flash-lite");
  expect(estimatedPriceRow("gemini-4-flash")).toBe("gemini-3.8-flash");
  expect(estimatedPriceRow("gemini-4-pro")).toBe("gemini-4-argon");
  // A newer flash-lite row never prices a new flash.
  const lite = MODEL_CATALOG["gemini-3.5-flash-lite"];
  if (!lite) throw new Error("no flash-lite row");
  MODEL_CATALOG["gemini-3.9-flash-lite"] = lite;
  try {
    expect(estimatedPriceRow("gemini-5-flash")).toBe("gemini-3.8-flash");
    expect(estimatedPriceRow("gemini-5-flash-lite")).toBe("gemini-3.9-flash-lite");
  } finally {
    delete MODEL_CATALOG["gemini-3.9-flash-lite"];
  }
  // A provider's own list names the maker even where the name doesn't.
  expect(estimatedPriceRow("nova-haiku", "anthropic")).toBe("claude-haiku-5-5");
  expect(estimatedPriceRow("nova", "unknown-maker")).toBeNull();
});

test("a model of no known family is priced at its maker's most expensive, marked estimated", () => {
  expect(pricedModelOf("claude-opus-5-5[1m]")).toEqual({ id: "claude-opus-5-5", estimated: false });
  const top = (maker: string) =>
    Math.max(...Object.values(MODEL_CATALOG).flatMap((m) => (m.provider === maker ? [m.prices.output] : [])));
  for (const [model, maker] of [
    ["claude-zephyr-1", "anthropic"],
    ["gpt-9-nova", "openai"],
  ] as const) {
    const priced = pricedModelOf(model);
    expect(priced?.estimated).toBe(true);
    expect(MODEL_CATALOG[priced?.id ?? ""]).toMatchObject({ provider: maker, prices: { output: top(maker) } });
  }
  // A name of no known family has no price, as before.
  expect(pricedModelOf("composer-9")).toBeNull();
  expect(pricedModelOf(null)).toBeNull();
});
