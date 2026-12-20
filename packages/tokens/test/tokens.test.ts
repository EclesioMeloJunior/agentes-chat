import { describe, expect, test } from "bun:test";
import { generate } from "../scripts/generate";
import * as tokens from "../src/index";

const SOURCE = new URL("../../ui/src/styles/tokens.css", import.meta.url).pathname;
const GENERATED = new URL("../src/generated.ts", import.meta.url).pathname;

describe("@agenteschat/tokens from tokens.css", () => {
  test("the generated file is current (run `bun run tokens` in packages/tokens)", async () => {
    expect(generate(await Bun.file(SOURCE).text())).toBe(await Bun.file(GENERATED).text());
  });

  // The phone, the emails and the error page have no pictures: every value they read is pinned here, so a change to
  // one shows in this snapshot's diff (`bun test --update-snapshots packages/tokens` after a deliberate change).
  test("every exported value", () => {
    const { light, dark, shadows, radius, agentRadius, space, text, tracking, fonts, motion, durations } = tokens;
    expect({
      light,
      dark,
      shadows,
      radius,
      agentRadius,
      space,
      text,
      tracking,
      fonts,
      motion,
      durations,
    }).toMatchSnapshot();
  });

  test("var() is resolved, and only the numbered space steps reach the phone's scale", () => {
    const theme =
      "--bg: #fff; --line: var(--bg); --e1: 0 1px 2px #000; --e2: 0 1px 2px #000; --e3: 0 1px 2px #000; --top: 0 1px 2px #000;";
    const out = generate(`
      :root, [data-theme] { --space-1: 4px; --space-half: 2px; --radius-md: 10px; --radius-item: var(--radius-md); --radius-agent: 30% 30% 30% 9%; }
      [data-theme="light"] { ${theme} }
      [data-theme="dark"] { ${theme} }
    `);
    expect(out).toContain("export const space = {\n  1: 4,\n} as const;");
    expect(out).toContain("item: 10,");
    expect(out).toContain('line: "#fff",');
    expect(out).not.toContain("var(");
  });

  test("UI motion stays short", () => {
    const { durations } = tokens;
    // Presses, menus and arrivals within 120 to 200ms, a panel's slide at most 260ms.
    for (const ms of [durations.fast, durations.base]) expect(ms >= 120 && ms <= 200).toBe(true);
    expect(durations.panel).toBeLessThanOrEqual(260);
    // Nothing over 300ms but a celebration.
    expect(durations.morph).toBeLessThanOrEqual(300);
  });
});
