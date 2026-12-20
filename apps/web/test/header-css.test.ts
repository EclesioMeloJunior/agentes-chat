import { expect, test } from "bun:test";
import { atRule, builtCss, declarations, topLevel } from "./built-css";

test("the channel header's icons take every icon button's plate on hover, are 32 boxes 8 apart, and a phone keeps the search as an icon", async () => {
  const css = await builtCss("src/styles.css", "src/components/channel-header.css", "src/components/search/search.css");
  const shipped = topLevel(css);
  const phone = atRule(css, "@media (max-width: 760px)");
  const last = (sheet: string, selector: string, property: string) =>
    declarations(sheet, selector)
      .filter(([p]) => p === property)
      .at(-1)?.[1];

  expect(last(shipped, ".channel__acts", "gap")).toBe("var(--space-2)");
  // At rest no plate: the header's icons are ghost buttons, and the kit's ghost draws none (the minifier writes
  // `background: transparent` as `0 0`). Hover, a press or an open popover show the plate every icon button shows, as
  // a dialog head's.
  expect(last(shipped, ".channel__icon.ac-btn", "background")).toBeUndefined();
  expect([last(shipped, ".ac-btn--ghost", "background"), last(shipped, ".ac-btn--ghost", "box-shadow")]).toEqual([
    "0 0",
    "none",
  ]);
  for (const state of [":hover", ":active", "[aria-pressed=true]", "[aria-expanded=true]"]) {
    const selector = `.channel__icon.ac-btn${state}`;
    expect([selector, last(shipped, selector, "background")]).toEqual([selector, "var(--plate)"]);
    expect([selector, last(shipped, selector, "box-shadow")]).toEqual([selector, "none"]);
  }
  expect(last(shipped, ".channel__icon.ac-btn", "color")).toBe("var(--muted)");
  expect(last(shipped, ".channel__icon.ac-btn:hover", "color")).toBe("var(--ink)");
  // A 32 box with no reach into the gap: boxes 8 apart, their 44 targets 4 past each side, never shared; the last
  // glyph's ink on the header's padding line.
  expect(last(shipped, ".channel__icon.ac-btn", "width")).toBe("var(--control-h-sm)");
  expect(last(shipped, ".channel__icon.ac-btn", "height")).toBe("var(--control-h-sm)");
  expect(last(shipped, ".channel__icon.ac-btn", "margin")).toBe("0");
  expect(last(shipped, ".channel__icon.ac-btn:after", "inset")).toBe(
    "calc((var(--control-h-sm) - var(--touch-target)) / 2) calc(-1 * var(--space-1))",
  );

  // The threads count: an ink pill in either theme (the page's color on the ink), never the header's own gray.
  expect(last(shipped, ".channel__icon-count.ac-count", "background")).toBe("var(--ink2)");
  expect(last(shipped, ".channel__icon-count.ac-count", "color")).toBe("var(--pane)");
  expect(last(shipped, ".channel__icon-count.ac-count", "font-weight")).toBe("700");
  expect(last(shipped, ".channel__icon-count.ac-count", "font-size")).toBe("10px");
  expect(last(shipped, ".channel__icon-count.ac-count", "box-shadow")).toBe("0 0 0 2px var(--pane)");

  // The name and the glyphs are an action line: the glyphs go under a name that can't keep its row beside them, and
  // the name wraps whole, never cut. The topic beside it never widens the line: the name alone sets where they go.
  // The minifier writes `1 1 0%` as `1`.
  expect(last(shipped, ".channel__line", "flex")).toBe("1");
  // On a phone the nav toggle stays on the name's first row.
  expect(last(phone, ".channel__header:has(>.channel__line)", "align-items")).toBe("flex-start");
  expect(last(phone, ".channel__head-text", "padding-block")).toContain("var(--control-h-md)");
  const name = ".channel__name-menu>span";
  expect(last(shipped, name, "text-overflow")).toBeUndefined();
  expect(last(shipped, name, "white-space")).toBeUndefined();
  expect(last(shipped, name, "overflow-wrap")).toBe("anywhere");
  expect(last(shipped, ".channel__head-text", "height")).toBeUndefined();
  expect(last(shipped, ".channel__head-text .channel__topic", "contain")).toBe("inline-size");
  expect(last(shipped, ".channel__head-text .channel__topic", "overflow")).toBe("hidden");
  // Its one line decides whether it fits; on the hidden line it shrinks to the box, cut there out of sight.
  expect(last(shipped, ".channel__head-text .channel__topic>span", "flex")).toBe("0 auto");
  expect(last(shipped, ".channel__head-text .channel__topic>span", "min-width")).toBe("0");
  expect(last(shipped, ".channel__head-text .channel__topic>span", "white-space")).toBe("nowrap");
  expect(last(shipped, ".channel__head-text .channel__topic>span", "text-overflow")).toBe("ellipsis");

  // The field: a soft plate with no line at rest, and it grows while it is used.
  expect(last(shipped, ".channel__search.search-box", "width")).toBe("220px");
  expect(last(shipped, ".channel__search.search-box:focus-within", "width")).toBe("300px");
  // Short of room the open field gives way, never the model's chip beside it (its words would wrap).
  expect(last(shipped, ".channel__acts>.channel__search.search-box", "min-width")).toBe("120px");
  expect(last(shipped, ".channel__acts:has(>.channel__search)>:not(.channel__search)", "flex-shrink")).toBe("0");
  expect(last(shipped, ".channel__search .search-box__field", "background")).toBe("var(--plate-soft)");
  // The minifier writes `transparent` as `#0000`.
  expect(last(shipped, ".channel__search .search-box__field", "border-color")).toBe("#0000");
  // The topic follows the title with no line between them.
  expect(last(shipped, ".channel__head-text .channel__topic", "border-left")).toBeUndefined();
  expect(last(shipped, ".channel__head-text .channel__topic>span", "border-left")).toBeUndefined();
  expect(last(shipped, ".channel__head-text .channel__topic>span", "color")).toBe("var(--muted)");

  // A phone: the topic and the field go; the search is an icon that opens a sheet.
  expect(last(phone, ".channel__head-text .channel__topic", "display")).toBe("none");
  expect(last(phone, ".channel__acts>.channel__search", "display")).toBe("none");
  // The icon shows at every width (the field opens in its place): nothing hides it.
  expect(last(shipped, ".channel__search-icon.ac-btn", "display")).toBeUndefined();
  expect(last(phone, ".channel__search-icon.ac-btn", "display")).toBeUndefined();

  // A search hit has its own cool mark, from the info color, never a mention's tan.
  expect(last(shipped, "[data-theme=light]", "--search-hit")).toContain("var(--info)");
  expect(last(shipped, "[data-theme=dark]", "--search-hit")).toContain("var(--info)");
  expect(last(shipped, ".search-hit__mark", "background")).toBe("var(--search-hit)");
});
