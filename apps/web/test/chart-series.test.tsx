import { afterEach, describe, expect, test } from "bun:test";
import { setupDom } from "@agenteschat/ui/testing/dom";

setupDom();

import { parseChart } from "@agenteschat/client/lib/chart";
import { cleanup, render as draw, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { ChartView } from "@/components/ChartBlock";
import { createI18n } from "@/i18n";

afterEach(cleanup);

const i18n = createI18n("pt-BR");
const render = (ui: ReactNode) => draw(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);

const chart = (extra: Record<string, unknown>) => {
  const spec = parseChart(
    JSON.stringify({
      type: "bar",
      title: "Orders by day",
      labels: ["Mon", "Tue", "Wed"],
      series: [
        { name: "Online", values: [6, 3, 0] },
        { name: "In store", values: [2, 1, 4] },
      ],
      ...extra,
    }),
  );
  if (!spec) throw new Error("expected a chart");
  return spec;
};

const bars = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(".chart-col__bar")];

describe("bar charts of several series", () => {
  test("stacked columns: every series drawn, each part on the one under it, totals over each column", async () => {
    const { container } = render(<ChartView spec={chart({ stacked: true, vertical: true })} />);
    expect(container.querySelector(".chart-series")?.getAttribute("data-vertical")).toBe("true");
    // Two series at three days: six parts, none dropped.
    expect(bars(container)).toHaveLength(6);
    const [newA, renewA] = bars(container);
    // The tallest stack (6 + 2) fills the column: "In store" starts where "Online" ends.
    expect(newA?.style.bottom).toBe("0%");
    expect(renewA?.style.bottom).toBe("75%");
    const totals = [...container.querySelectorAll<HTMLElement>(".chart-col__total")];
    expect(totals.map((t) => t.textContent)).toEqual(["8", "4", "4"]);
    // Each total rises with its stack and sits on it, not at the top of the column.
    await waitFor(() => expect(totals.map((t) => t.style.bottom)).toEqual(["100%", "50%", "50%"]));
    expect([...container.querySelectorAll(".chart-legend span")].map((s) => s.textContent)).toEqual([
      "Online",
      "In store",
    ]);
  });

  test("a stack whose last part is zero rounds the part under it", () => {
    const spec = chart({
      stacked: true,
      vertical: true,
      series: [
        { name: "Online", values: [6, 3, 0] },
        { name: "In store", values: [2, 0, 4] },
      ],
    });
    const { container } = render(<ChartView spec={spec} />);
    const ends = [...container.querySelectorAll<HTMLElement>(".chart-col__track")].map((t) =>
      [...t.querySelectorAll(".chart-col__bar")].map((b) => b.getAttribute("data-end")),
    );
    expect(ends).toEqual([
      ["false", "true"],
      ["true", "false"],
      ["false", "true"],
    ]);
  });

  test("past three series every series keeps its own color", () => {
    const spec = { ...chart({}), series: [1, 2, 3, 4].map((n) => ({ name: `S${n}`, values: [n, n, n] })) };
    const { container } = render(<ChartView spec={spec} />);
    const swatches = [...container.querySelectorAll<HTMLElement>(".chart-legend i")].map((i) => i.style.background);
    expect(new Set(swatches).size).toBe(4);
  });

  test("side by side rows: each series in its own lane from zero, both values said", () => {
    const { container } = render(<ChartView spec={chart({})} />);
    expect(container.querySelector(".chart-series")?.getAttribute("data-vertical")).toBe("false");
    const [newA, renewA] = bars(container);
    expect(newA?.style.left).toBe("0%");
    expect(renewA?.style.left).toBe("0%");
    expect(renewA?.style.top).toBe("50%");
    expect(container.querySelector(".chart-bar__value")?.textContent).toBe("6 · 2");
  });

  test("one series going right keeps the dithered bars", () => {
    const one = parseChart(
      JSON.stringify({ type: "bar", title: "X", labels: ["a", "b"], series: [{ name: "X", values: [1, 2] }] }),
    );
    if (!one) throw new Error("expected a chart");
    const { container } = render(<ChartView spec={one} />);
    expect(container.querySelector(".chart-bars")).not.toBeNull();
    expect(container.querySelector(".chart-series")).toBeNull();
  });
});
