import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = (file: string) => readFileSync(join(import.meta.dir, "../../src/features", file), "utf8");

/** The rows a group of Você draws: its `<GroupedRow` between its header and the next one. */
const rowsUnder = (screen: string, header: string) => {
  const from = screen.indexOf(`<GroupedHeader>{t("${header}")}</GroupedHeader>`);
  const to = screen.indexOf("</GroupedList>", from);
  return screen.slice(from, to).match(/<GroupedRow\b/g)?.length ?? 0;
};

describe("Você stays a short list", () => {
  test("Preferences holds about eight rows: how the app looks and sounds is one Aparência page", () => {
    const me = src("me/MeScreen.tsx");
    // Nine at most: Linked accounts shows only to an account that may link an outside app.
    expect(rowsUnder(me, "mobile.me.preferences")).toBeLessThanOrEqual(9);
    expect(me).toContain('onPress={() => open("/me/appearance")}');
    for (const moved of ["/me/chat-look", "/me/agent-style", "/me/home-layout", "/me/app-icon"])
      expect([moved, me.includes(`open("${moved}")`)]).toEqual([moved, false]);
    const appearance = src("me/AppearanceScreen.tsx");
    for (const held of ["/me/chat-look", "/me/agent-style", "/me/home-layout", "/me/app-icon"])
      expect([held, appearance.includes(`push("${held}")`)]).toEqual([held, true]);
    expect(appearance).toContain("onPress={pickTheme}");
    expect(appearance).toContain("onPress={pickSound}");
  });
});
