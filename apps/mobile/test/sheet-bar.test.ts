import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = (path: string) => readFileSync(join(import.meta.dir, "../src", path), "utf8");

describe("one bar for the task sheets", () => {
  test("the code, the chart, New, Share and a pick have the kit's bar; a form's header is the same bar inset", () => {
    const bar = src("ui/SheetBar.tsx");
    expect(bar).toContain('label={icon === "x" ? t("mobile.common.close") : t("mobile.common.back")}');
    expect(bar).toContain("edge: { paddingTop: SHEET_BAR.top, paddingHorizontal: SHEET_X },");
    expect(bar).toContain('row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: SHEET_BAR.height },');
    expect(src("features/chat/CodeCard.tsx")).toMatch(/<SheetBar\s+title=\{codeLabel\(code\.lang\)/);
    expect(src("features/chat/CodeCard.tsx")).toContain("trailing={<CopyButton text={code.text} plate />}");
    expect(src("features/chat/ChartCard.tsx")).toContain("<SheetBar onClose={() => router.back()} />");
    expect(src("features/new/NewScreen.tsx")).toContain('<SheetBar title={t("mobile.new.title")} onClose={cancel} />');
    expect(src("features/share/ShareScreen.tsx")).toContain(
      '<SheetBar title={t("mobile.share.title")} onClose={cancel} />',
    );
    // A form's header closes its sheet (×); none draws a back inside a sheet.
    expect(src("features/new/parts.tsx")).toContain(
      "<SheetBar inset title={title} onClose={onPress ?? (() => goBack())} />",
    );
    // None keeps a bar of its own.
    for (const file of ["features/new/NewScreen.tsx", "features/share/ShareScreen.tsx"]) {
      expect({ file, own: src(file).includes("function SheetBar(") }).toEqual({ file, own: false });
      expect({ file, cancel: src(file).includes('t("mobile.common.cancel")') }).toEqual({ file, cancel: false });
    }
  });

  test("on Android the bar is Material 3's: under the handle's band, a plain close, the title after it in Title Large", () => {
    const bar = src("ui/SheetBar.tsx");
    const android = bar.slice(bar.indexOf("if (ANDROID) {"), bar.indexOf("const styles = StyleSheet.create("));
    const ios = android.slice(android.indexOf("\n  return (\n"));
    const own = android.slice(0, android.indexOf("\n  return (\n"));
    // A plain icon button (no plate) in a 48 target, and nothing to balance: the title isn't centered.
    expect(own).toMatch(/<IconButton\s+icon=\{icon\}\s+label=/);
    expect(own).not.toContain("plate");
    expect(own).not.toContain("styles.side");
    expect(own).toContain(
      '<Text variant="title2" style={styles.androidTitle} accessibilityRole="header" numberOfLines={1}>',
    );
    expect(own).toContain("paddingLeft: onClose ? BAR_EDGE : SHEET_X,");
    expect(own).toContain("paddingRight: trailing ? BAR_EDGE : SHEET_X,");
    expect(bar).toContain("const TARGET = 48;");
    expect(bar).toContain("const BAR_EDGE = 4;");
    // Its row starts where every sheet's content does on Android: under the handle's 48 band (`SHEET_TOP`).
    expect(bar).toContain("androidEdge: { paddingTop: SHEET_TOP },");
    expect(bar).toContain(
      'androidRow: { flexDirection: "row", alignItems: "center", gap: BAR_EDGE, minHeight: TARGET },',
    );
    expect(bar).toContain("androidTitle: { flex: 1, fontWeight: weights.regular },");
    expect(bar).toContain('target: { width: TARGET, height: TARGET, alignItems: "center", justifyContent: "center" },');
    expect(bar).toContain("leadOut: { marginLeft: BAR_EDGE - SHEET_X },");
    expect(bar).toContain("trailOut: { marginRight: BAR_EDGE - SHEET_X },");
    // The close's glyph (24, centred in its 48) sits on the content's 16, and the title starts at a top app bar's 56.
    expect(4 + (48 - 24) / 2).toBe(16);
    expect(4 + 48 + 4).toBe(56);
    // iOS's close is the system's bar button (`bar`), with its centered title and the side that balances it.
    expect(ios).toMatch(/<IconButton\s+icon=\{icon\}\s+bar\s+label=/);
    expect(ios).toContain('<Text variant="title" style={styles.title} accessibilityRole="header" numberOfLines={1}>');
    expect(ios).toContain("<View style={styles.side}>{trailing}</View>");
  });

  test("New and Share grow to the whole screen while typed in, through TrueSheet's own detents", () => {
    for (const file of ["features/new/NewScreen.tsx", "features/share/ShareScreen.tsx"]) {
      const screen = src(file);
      expect({ file, sheet: screen.includes("const navigation = useTrueSheetNavigation();") }).toEqual({
        file,
        sheet: true,
      });
      expect({
        file,
        set: screen.includes("navigation.setOptions({ detents: typing ? DETENTS_TYPING : DETENTS_REST });"),
      }).toEqual({ file, set: true });
      expect({ file, screens: screen.includes("sheetAllowedDetents") }).toEqual({ file, screens: false });
    }
  });
});
