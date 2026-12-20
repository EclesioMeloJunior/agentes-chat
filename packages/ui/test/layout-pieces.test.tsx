import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRef } from "react";
import { setupDom } from "../testing/dom";

setupDom();

import { cleanup, render } from "@testing-library/react";
import { Fill, Row, Stack } from "../src";

afterEach(cleanup);

const classesOf = (el: Element) => [...el.classList].sort();

describe("the layout pieces", () => {
  test("a stack and a row are a step of the scale apart, 12 unless told; a row centres its children", () => {
    const view = render(
      <>
        <Stack data-testid="stack" />
        <Row data-testid="row" />
        <Fill data-testid="fill" />
      </>,
    );
    expect(classesOf(view.getByTestId("stack"))).toEqual(["ac-lay--gap-3", "ac-lay-stack"]);
    expect(classesOf(view.getByTestId("row"))).toEqual(["ac-lay--align-center", "ac-lay--gap-3", "ac-lay-row"]);
    expect(classesOf(view.getByTestId("fill"))).toEqual(["ac-lay-fill"]);
  });

  test("the element, the gap, the alignment and a wrapping row's own line gap are asked for by prop", () => {
    const view = render(
      <>
        <Stack data-testid="stack" as="ul" gap="form" align="stretch" className="screen-list" />
        <Row data-testid="row" as="footer" gap={2} align="baseline" justify="between" wrap rowGap={1} />
        <Row data-testid="nowrap" rowGap={1} />
      </>,
    );
    const stack = view.getByTestId("stack");
    expect(stack.tagName).toBe("UL");
    expect(classesOf(stack)).toEqual(["ac-lay--align-stretch", "ac-lay--gap-form", "ac-lay-stack", "screen-list"]);
    const row = view.getByTestId("row");
    expect(row.tagName).toBe("FOOTER");
    expect(classesOf(row)).toEqual([
      "ac-lay--align-baseline",
      "ac-lay--gap-2",
      "ac-lay--justify-between",
      "ac-lay--rowgap-1",
      "ac-lay--wrap",
      "ac-lay-row",
    ]);
    // A line gap means nothing on a row that never wraps.
    expect(classesOf(view.getByTestId("nowrap"))).not.toContain("ac-lay--rowgap-1");
  });

  test("their sheet only places children: no margin, padding or colour for a screen to undo", () => {
    const css = readFileSync(join(import.meta.dir, "../src/styles/pieces.css"), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      "",
    );
    const allowed = new Set([
      "display",
      "flex-direction",
      "flex-wrap",
      "flex",
      "gap",
      "row-gap",
      "align-items",
      "justify-content",
      "min-width",
    ]);
    // The one exception: a list piece drops the browser's list styles, with no weight to beat an author's rule.
    const LIST_RESET = ":where(ul, ol):where(.ac-lay-stack, .ac-lay-row)";
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
      selector: (m[1] as string).trim(),
      props: [...(m[2] as string).matchAll(/([a-z-]+)\s*:/g)].map((p) => p[1] as string),
    }));
    expect(rules.length).toBeGreaterThan(0);
    for (const { selector, props } of rules) {
      if (selector === LIST_RESET) {
        expect(props.sort()).toEqual(["list-style", "margin", "padding"]);
        continue;
      }
      expect(selector).toMatch(/^\.ac-lay-/);
      expect(props.filter((p) => !allowed.has(p))).toEqual([]);
    }
    expect(rules.map((r) => r.selector)).toContain(LIST_RESET);
  });

  test("a ref reaches the piece's element", () => {
    const row = createRef<HTMLElement>();
    const stack = createRef<HTMLElement>();
    const fill = createRef<HTMLElement>();
    render(
      <Stack ref={stack} as="ul">
        <Row ref={row} as="li">
          <Fill ref={fill} />
        </Row>
      </Stack>,
    );
    expect(stack.current?.tagName).toBe("UL");
    expect(row.current?.tagName).toBe("LI");
    expect(fill.current?.className).toBe("ac-lay-fill");
  });

  test("the pieces' sheet comes before the parts', so a part's own rule wins a tie with a piece", () => {
    const index = readFileSync(join(import.meta.dir, "../src/styles/index.css"), "utf8");
    expect(index.indexOf('@import "./pieces.css"')).toBeGreaterThan(-1);
    expect(index.indexOf('@import "./pieces.css"')).toBeLessThan(index.indexOf('@import "./components.css"'));
  });
});
