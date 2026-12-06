import { describe, expect, test } from "bun:test";
import { countBy, jsxProps } from "./jsx-scan";
import { cssText, files, ratchet, read } from "./ratchet";

/*
 * One dialog, one close (G1, G2). The kit's `Dialog` and `DetailsDialog` share one frame (`DialogShell`): its scrim, its
 * inset, its close and its way out. These ratchets hold what still goes around it at today's count, file by file: a
 * screen can lose a copy, never gain one.
 */
const WEB_TSX = files("apps/web/src/**/*.tsx");
const APP_TSX = [...WEB_TSX, ...files("apps/desktop/src/**/*.tsx")];
const APP_CSS = [...files("apps/web/src/**/*.css"), ...files("apps/desktop/src/**/*.css")];
const KIT_TSX = files("packages/ui/src/**/*.tsx");

/** Only colour changes an app may make to a dialog's own parts. */
const COLOUR = new Set(["color", "background", "background-color", "border-color", "fill", "stroke", "opacity"]);

/** The innermost rules of a sheet: a selector and its declarations, whatever at-rule wraps them. */
const innerRules = (css: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: (m[1] ?? "").trim(),
    props: (m[2] ?? "")
      .split(";")
      .map((d) => d.split(":")[0]?.trim().toLowerCase() ?? "")
      .filter(Boolean),
  }));

describe("one dialog", () => {
  test("a modal of an app's own (role=dialog, a Radix root) is the kit's Dialog: no new one", () => {
    const own = countBy(
      APP_TSX,
      read,
      (s) => s.match(/role=\{?["']?(alert)?dialog\b|\b(Alert)?Dialog\.Root\b/g)?.length ?? 0,
    );
    expect(ratchet("own-dialogs", own)).toEqual([]);
  });

  test("an app never sets the dialog's inset (`--dialog-pad`)", () => {
    expect(countBy(APP_CSS, cssText, (s) => s.match(/--dialog-pad\s*:/g)?.length ?? 0)).toEqual({});
  });

  test("an app restyles a dialog's parts in colour only", () => {
    const parts = countBy(
      APP_CSS,
      cssText,
      (s) =>
        innerRules(s).filter((r) => /\.ac-(dialog|details)__/.test(r.selector) && r.props.some((p) => !COLOUR.has(p)))
          .length,
    );
    expect(ratchet("dialog-parts", parts)).toEqual([]);
  });

  test("a dialog's width is its kind (`size`), not a number of its own", () => {
    const widths = (paths: string[]) =>
      countBy(paths, read, (s) => jsxProps(s, "Dialog").filter((p) => /\bwidth=/.test(p)).length);
    expect(widths(APP_TSX)).toEqual({});
  });
});

describe("one close", () => {
  const iconClose = (s: string) =>
    jsxProps(s, "Button").filter((p) => /\bicon="close"/.test(p) && /\biconOnly\b/.test(p)).length;

  test("an icon-only × is the kit's CloseButton: none left in the kit", () => {
    const kit = countBy(
      KIT_TSX.filter((p) => !p.endsWith("/CloseButton.tsx")),
      read,
      iconClose,
    );
    expect(kit).toEqual({});
  });

  test("no app has a hand-made icon-only ×", () => {
    expect(countBy(APP_TSX, read, iconClose)).toEqual({});
  });
});
