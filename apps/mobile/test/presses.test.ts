import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = (path: string) => readFileSync(join(import.meta.dir, "../src", path), "utf8");

test("a row's remove × is a finger's target that lights under the finger, and the row keeps its height", () => {
  const grouped = src("ui/Grouped.tsx");
  const remove = grouped.slice(grouped.indexOf("{remove ? ("), grouped.indexOf("{buttons?.length ? ("));
  expect(remove).toContain("unstable_pressDelay={PRESS_DELAY}");
  // Lit in the sunken fill on iOS; on Android Material's ripple around the glyph instead (its 40dp circle). Beside more
  // than one line on iOS its circle stands on the label's line (`buttonOnLine`).
  expect(remove).toContain("[styles.button, styles.remove, buttonOnLine, pressed ? pressedFill : null]");
  expect(grouped).toContain("const pressedFill = ANDROID ? null : { backgroundColor: c.sunken };");
  expect(remove).toContain("android_ripple={rippleOf(c.ripple, ICON_RIPPLE)}");
  expect(grouped).toContain("const ICON_RIPPLE = { borderless: true, radius: 20 } as const;");
  expect(remove).not.toContain("hitSlop");
  expect(grouped).toContain(
    'button: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: "center", justifyContent: "center" },',
  );
  // Pulled back by the circle's overhang (14 around a 16 glyph) and the row's 12 gap: the glyph stays put.
  expect(grouped).toContain("remove: { margin: -(TOUCH - REMOVE_GLYPH) / 2, marginLeft: -12 },");
  expect(16 + 2 * ((44 - 16) / 2)).toBe(44);
});

test("a plate button answers a press once: the system glass's own on iOS 26, else the kit's scale and a still glass", () => {
  const button = src("ui/IconButton.tsx");
  // iOS 26: the system's bar button, whose interactive glass is the only answer (no scale of ours around it).
  expect(button).toContain("if ((bar || (plate && liquidHere)) && !small && !mark && drawsBarButton(icon)) {");
  const bar = src("ui/BarButton.tsx");
  expect(bar).toContain('glass: { variant: "regular", interactive: !disabled,');
  expect(bar).not.toContain("PressScale");
  // Otherwise the kit's scale over a glass that doesn't answer too.
  expect(button).toMatch(/<Glass\s+liquid\s+interactive=\{false\}/);
  const glass = src("ui/Glass.tsx");
  expect(glass).toContain("isInteractive={interactive}");
  // Other glass (the docks) keeps the system's answer to a touch.
  expect(glass).toContain("interactive = true,");
});
