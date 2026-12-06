import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * A list where only some rows open a menu: a row without the three dots kept its buttons at the row's end, where the
 * dots stand on the others, so the members' message buttons zigzagged down the list. A row now keeps the dots' room
 * (`moreRoom`) while any row of its list has them.
 */
const src = (file: string) => readFileSync(join(import.meta.dir, "../../src", file), "utf8");

describe("a row's buttons stay in one column when only some rows have the three dots", () => {
  const row = src("ui/Grouped.tsx");

  test("GroupedRow keeps the dots' room, an empty box of their size on the label's line", () => {
    expect(row).toContain("moreRoom?: boolean;");
    expect(row).toContain("  moreRoom = false,");
    expect(row).toMatch(
      /\) : moreRoom \? \(\s*<View style=\{\[onLine\(MORE_GLYPH\), styles\.moreRoom\]\} \/>\s*\) : null\}/,
    );
    expect(row).toContain("moreRoom: { width: MORE_GLYPH, height: MORE_GLYPH },");
    // The dots themselves are that box: the glyph is drawn `size` by `size` on both platforms.
    expect(row).toContain('<Icon name="more" size={MORE_GLYPH} color={quiet} />');
    expect(src("ui/Icon.tsx")).toContain("<Svg width={size} height={size}");
  });

  test("the members list keeps it on every row without a menu while any row has one", () => {
    const page = src("features/members/MembersPage.tsx");
    expect(page).toContain("const anyMenu = sorted.some(");
    expect(page).toContain(
      "(m) => memberActions(m.userId === meId, Boolean(removable(m)), givesCargos(m)).length > 0,",
    );
    expect(page).toContain("moreRoom={anyMenu}");
    expect(page).toContain(
      "{...(acts.length > 0 ? { more: true, onPress: () => onMenu(m, acts) } : moreRoom ? { moreRoom: true } : {})}",
    );
  });
});
