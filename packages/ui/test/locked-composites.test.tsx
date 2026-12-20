import { describe, expect, test } from "bun:test";
import { setupDom } from "../testing/dom";

setupDom();

import { render } from "@testing-library/react";
import { Locked, OptionList } from "../src";

const steps = [
  { value: "low", label: "Baixo" },
  { value: "high", label: "Alto" },
];

describe("what a fieldset can't reach, inside Locked", () => {
  test("an option list shows the look of its own disabled state", () => {
    const { container } = render(
      <Locked when>
        <OptionList
          aria-label="Quem"
          value="low"
          onValueChange={() => {}}
          options={steps.map((s) => ({ value: s.value, title: s.label }))}
        />
      </Locked>,
    );
    expect(container.querySelector(".ac-optlist--locked")).not.toBeNull();
  });
});
