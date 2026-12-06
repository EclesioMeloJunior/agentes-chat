import { describe, expect, test } from "bun:test";
import { setupDom } from "../testing/dom";

setupDom();

import { act, fireEvent, render } from "@testing-library/react";
import { Avatar, Button, Disclosure } from "../src";

describe("Disclosure as a list row", () => {
  test("its line is the face, the name, what ends it and the chevron; closed by default, it opens in place", async () => {
    const { container } = render(
      <Disclosure face={<Avatar name="Gmail" size="sm" />} summary="Gmail" end={<span>1 de 7 agentes</span>}>
        <span>Conectado como ana@example.com</span>
        <div className="ac-acts">
          <Button size="sm" variant="ghost">
            Quem usa
          </Button>
        </div>
      </Disclosure>,
    );
    const row = container.querySelector("details.ac-list__row.ac-disclosure--row") as HTMLDetailsElement;
    const line = row.querySelector("summary.ac-foldrow__head.ac-mediarow") as HTMLElement;
    expect([...line.children].map((c) => c.getAttribute("class"))).toEqual([
      "ac-mediarow__face",
      "ac-mediarow__head",
      "ac-mediarow__end ac-mediarow__end--wrap",
      "ac-icon ac-disclosure__chevron",
    ]);
    expect(row.open).toBe(false);
    await act(async () => fireEvent.click(line));
    expect(row.open).toBe(true);
  });

  test("a plain fold keeps its one line of words", () => {
    const { container } = render(<Disclosure summary="Advanced">x</Disclosure>);
    expect(container.querySelector(".ac-foldrow__head")).toBeNull();
    expect(container.querySelector(".ac-disclosure--row")).toBeNull();
  });
});
